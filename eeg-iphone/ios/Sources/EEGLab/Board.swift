import CoreBluetooth
import Foundation

/// Who receives the news from the board (the Bridge to the web page).
@MainActor
protocol BoardDelegate: AnyObject {
    func boardStatus(_ text: String)
    func boardConnected(_ name: String)
    func boardPacket(_ data: Data)
    /// The connection failed (before boardConnected).
    func boardError(_ text: String)
    /// Connection ended: reason = nil if we asked for it.
    func boardDisconnected(_ reason: String?)
}

/// Bluetooth of the NPG Lite with the Chords BLE firmware (same protocol as Chords-Python, chords_ble.py):
/// looks for a device whose name starts with "NPG", subscribes to the notifications of the data characteristic,
/// writes "START" in the command characteristic and passes the packets on as they arrive (the decoding is done
/// by the web page, web/js/board.js).
@MainActor
final class Board: NSObject, @preconcurrency CBCentralManagerDelegate, @preconcurrency CBPeripheralDelegate {
    static let service = CBUUID(string: "4fafc201-1fb5-459e-8fcc-c5c9c331914b")
    static let dataCharacteristic = CBUUID(string: "beb5483e-36e1-4688-b7f5-ea07361b26a8")
    static let commandCharacteristic = CBUUID(string: "0000ff01-0000-1000-8000-00805f9b34fb")
    static let namePrefixes = ["NPG", "npg"]
    static let searchSeconds: Double = 15
    static let connectionSeconds: Double = 15

    private enum Phase { case idle, searching, connecting, active }

    weak var delegate: BoardDelegate?

    private var central: CBCentralManager?
    private var phase = Phase.idle
    private var peripheral: CBPeripheral?
    private var name = ""
    private var data: CBCharacteristic?
    private var commands: CBCharacteristic?
    private var waiting: Task<Void, Never>?

    // MARK: commands from the page

    func connect() {
        guard phase == .idle else { return }
        phase = .searching
        if let central {
            if central.state == .poweredOn { startSearch() } else { checkState(central.state) }
        } else {
            // The first time iOS asks for the Bluetooth permission; then centralManagerDidUpdateState arrives.
            delegate?.boardStatus(tr("Turning on Bluetooth…", "Accendo il Bluetooth…"))
            central = CBCentralManager(delegate: self, queue: nil)
        }
    }

    func disconnect() {
        finish(nil)
    }

    // MARK: steps of the connection

    private func startSearch() {
        delegate?.boardStatus(tr("Looking for the board… (on and nearby?)", "Cerco la scheda… (accesa e vicina?)"))
        central?.scanForPeripherals(withServices: nil, options: nil)
        wait(Self.searchSeconds) { [weak self] in
            self?.finish(tr("No board found. Turn it on, bring it closer and close Chords on the PC: the board accepts only one connection.",
                            "Nessuna scheda trovata. Accendila, avvicinala e chiudi Chords sul PC: la scheda accetta un solo collegamento."))
        }
    }

    private func wait(_ seconds: Double, then: @escaping @MainActor () -> Void) {
        waiting?.cancel()
        waiting = Task { @MainActor in
            try? await Task.sleep(for: .seconds(seconds))
            if !Task.isCancelled { then() }
        }
    }

    /// Closes everything. message = nil if the page asked for it.
    private func finish(_ message: String?) {
        waiting?.cancel()
        waiting = nil
        if central?.isScanning == true { central?.stopScan() }
        let wasActive = phase == .active
        let wasIdle = phase == .idle
        if let peripheral {
            peripheral.delegate = nil
            central?.cancelPeripheralConnection(peripheral)
        }
        phase = .idle
        peripheral = nil
        data = nil
        commands = nil
        if wasIdle { return }
        if wasActive || message == nil {
            delegate?.boardDisconnected(message)
        } else if let message {
            delegate?.boardError(message)
        }
    }

    private func checkState(_ state: CBManagerState) {
        switch state {
        case .poweredOn:
            if phase == .searching, central?.isScanning != true { startSearch() }
        case .poweredOff:
            finish(tr("The iPhone Bluetooth is off: turn it on from Control Centre.",
                      "Il Bluetooth dell'iPhone è spento: accendilo dal Centro di Controllo."))
        case .unauthorized:
            finish(tr("The app is not allowed to use Bluetooth: Settings > Apps > EEG Lab > Bluetooth.",
                      "L'app non ha il permesso di usare il Bluetooth: Impostazioni > App > EEG Lab > Bluetooth."))
        case .unsupported:
            finish(tr("This device does not have the Bluetooth it needs (Bluetooth LE).",
                      "Questo dispositivo non ha il Bluetooth che serve (Bluetooth LE)."))
        default:
            break // .unknown, .resetting: wait for the next change
        }
    }

    // MARK: CBCentralManagerDelegate

    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        checkState(central.state)
    }

    func centralManager(
        _ central: CBCentralManager,
        didDiscover peripheral: CBPeripheral,
        advertisementData: [String: Any],
        rssi RSSI: NSNumber
    ) {
        guard phase == .searching else { return }
        let advertisedName = (advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? peripheral.name ?? ""
        guard Self.namePrefixes.contains(where: { advertisedName.hasPrefix($0) }) else { return }
        central.stopScan()
        phase = .connecting
        self.peripheral = peripheral
        name = advertisedName
        peripheral.delegate = self
        delegate?.boardStatus(tr("Connecting to \(name)…", "Collegamento a \(name)…"))
        central.connect(peripheral, options: nil)
        wait(Self.connectionSeconds) { [weak self] in
            self?.finish(tr("The board does not answer. Turn it off and on again, then retry.",
                            "La scheda non risponde. Spegnila e riaccendila, poi riprova."))
        }
    }

    func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        guard peripheral === self.peripheral else { return }
        peripheral.discoverServices([Self.service])
    }

    func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: (any Error)?) {
        guard peripheral === self.peripheral else { return }
        let reason = error?.localizedDescription ?? tr("unknown reason", "motivo sconosciuto")
        finish(tr("Connection failed: \(reason).", "Collegamento non riuscito: \(reason)."))
    }

    func centralManager(
        _ central: CBCentralManager,
        didDisconnectPeripheral peripheral: CBPeripheral,
        error: (any Error)?
    ) {
        // If we closed it, self.peripheral is already nil and there is nothing to say.
        guard peripheral === self.peripheral else { return }
        finish(tr("The board disconnected (off, flat or too far away?).",
                  "La scheda si è scollegata (spenta, scarica o troppo lontana?)."))
    }

    // MARK: CBPeripheralDelegate

    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: (any Error)?) {
        guard peripheral === self.peripheral else { return }
        guard let service = peripheral.services?.first(where: { $0.uuid == Self.service }) else {
            finish(tr("This board does not have the Chords BLE service: check the firmware.",
                      "Questa scheda non ha il servizio di Chords BLE: controlla il firmware."))
            return
        }
        peripheral.discoverCharacteristics([Self.dataCharacteristic, Self.commandCharacteristic], for: service)
    }

    func peripheral(
        _ peripheral: CBPeripheral,
        didDiscoverCharacteristicsFor service: CBService,
        error: (any Error)?
    ) {
        guard peripheral === self.peripheral else { return }
        let found = service.characteristics ?? []
        data = found.first { $0.uuid == Self.dataCharacteristic }
        commands = found.first { $0.uuid == Self.commandCharacteristic }
        guard let data, commands != nil else {
            finish(tr("The board lacks the Chords BLE characteristics: check the firmware.",
                      "Alla scheda mancano le caratteristiche di Chords BLE: controlla il firmware."))
            return
        }
        peripheral.setNotifyValue(true, for: data)
    }

    func peripheral(
        _ peripheral: CBPeripheral,
        didUpdateNotificationStateFor characteristic: CBCharacteristic,
        error: (any Error)?
    ) {
        guard peripheral === self.peripheral, characteristic.uuid == Self.dataCharacteristic else { return }
        if let error {
            finish(tr("The board does not send the data: \(error.localizedDescription)",
                      "La scheda non manda i dati: \(error.localizedDescription)"))
            return
        }
        guard let commands else { return }
        let start = Data("START".utf8)
        if commands.properties.contains(.write) {
            peripheral.writeValue(start, for: commands, type: .withResponse) // like Chords-Python
        } else {
            peripheral.writeValue(start, for: commands, type: .withoutResponse)
            connected()
        }
    }

    func peripheral(_ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: (any Error)?) {
        guard peripheral === self.peripheral, characteristic.uuid == Self.commandCharacteristic else { return }
        if let error {
            finish(tr("The board did not accept the START command: \(error.localizedDescription)",
                      "La scheda non ha accettato il comando START: \(error.localizedDescription)"))
        } else {
            connected()
        }
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: (any Error)?) {
        guard peripheral === self.peripheral, characteristic.uuid == Self.dataCharacteristic, error == nil,
              let value = characteristic.value
        else { return }
        delegate?.boardPacket(value)
    }

    private func connected() {
        guard phase == .connecting else { return }
        waiting?.cancel()
        waiting = nil
        phase = .active
        delegate?.boardConnected(name)
    }
}
