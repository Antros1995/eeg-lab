// Connection to the board. All the connections (the simulator too) have the same shape:
//   name                      board name, after connect()
//   async connect()           asks for the board and starts the data
//   async disconnect()
//   onPacket(bytes, ms)       called for every notification (Uint8Array, performance.now())
//   onStatus(text)            progress messages
//   onDisconnected(reason)    reason = null if we asked for it
//
// Two real connections:
//   - WebBluetoothConnection: Chrome/Edge on the PC or on Android (Web Bluetooth, like Chords Web);
//   - IPhoneConnection: inside the iPhone app, where Bluetooth is handled by the Swift shell
//     (Safari has no Web Bluetooth).

import {
  SERVICE,
  DATA_CHARACTERISTIC,
  COMMAND_CHARACTERISTIC,
  NAME_PREFIXES,
  START_COMMAND,
} from "./board.js";
import { tr } from "./lang.js";

class Base {
  constructor() {
    this.name = null;
    this.onPacket = () => {};
    this.onStatus = () => {};
    this.onDisconnected = () => {};
  }
}

export class WebBluetoothConnection extends Base {
  static available() {
    return typeof navigator !== "undefined" && !!navigator.bluetooth;
  }

  async connect() {
    this._wanted = false;
    this.onStatus(tr("Choose the board in the browser window…", "Scegli la scheda nella finestra del browser…"));
    const device = await navigator.bluetooth.requestDevice({
      filters: NAME_PREFIXES.map((p) => ({ namePrefix: p })),
      optionalServices: [SERVICE],
    });
    this.device = device;
    this.name = device.name || "NPG";
    device.addEventListener("gattserverdisconnected", () =>
      this.onDisconnected(this._wanted ? null : tr("The board disconnected (switched off, flat or too far away?)",
        "La scheda si è scollegata (spenta, scarica o troppo lontana?)"))
    );
    this.onStatus(tr(`Connecting to ${this.name}…`, `Collegamento a ${this.name}…`));
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE);
    const data = await service.getCharacteristic(DATA_CHARACTERISTIC);
    const commands = await service.getCharacteristic(COMMAND_CHARACTERISTIC);
    data.addEventListener("characteristicvaluechanged", (e) => {
      const v = e.target.value;
      const copy = new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength));
      this.onPacket(copy, performance.now());
    });
    await data.startNotifications();
    const start = new TextEncoder().encode(START_COMMAND);
    if (commands.writeValueWithResponse) await commands.writeValueWithResponse(start);
    else await commands.writeValue(start);
    this.onStatus(tr(`Connected to ${this.name}`, `Collegato a ${this.name}`));
  }

  async disconnect() {
    this._wanted = true;
    if (this.device?.gatt?.connected) this.device.gatt.disconnect();
    else this.onDisconnected(null);
  }
}

// Bridge with the Swift shell of the iPhone app (eeg-iphone/ios/Sources/EEGLab/Bridge.swift and Board.swift):
//   JS → Swift: window.webkit.messageHandlers.board.postMessage({ action: "connect" | "disconnect" })
//   Swift → JS: window.eegBridge.connected(name)
//               window.eegBridge.packet(base64)       the bytes of the data characteristic, as they arrive
//               window.eegBridge.status(text)
//               window.eegBridge.error(text)          the connection failed
//               window.eegBridge.disconnected(reason) reason = null if we asked for it
export class IPhoneConnection extends Base {
  static available() {
    return typeof window !== "undefined" && !!window.webkit?.messageHandlers?.board;
  }

  connect() {
    return new Promise((resolve, reject) => {
      let waiting = true; // until "connected" arrives, errors and closings make connect() fail
      const fail = (text) => {
        waiting = false;
        reject(new Error(text));
      };
      window.eegBridge = {
        connected: (name) => {
          waiting = false;
          this.name = name;
          this.onStatus(tr(`Connected to ${name}`, `Collegato a ${name}`));
          resolve();
        },
        packet: (base64) => {
          const text = atob(base64);
          const bytes = new Uint8Array(text.length);
          for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
          this.onPacket(bytes, performance.now());
        },
        status: (text) => this.onStatus(text),
        error: (text) => (waiting ? fail(text) : this.onDisconnected(text)),
        disconnected: (reason) => (waiting ? fail(reason || tr("Connection cancelled", "Collegamento annullato"))
          : this.onDisconnected(reason)),
      };
      this.onStatus(tr("Looking for the board…", "Cerco la scheda…"));
      window.webkit.messageHandlers.board.postMessage({ action: "connect" });
    });
  }

  async disconnect() {
    window.webkit.messageHandlers.board.postMessage({ action: "disconnect" });
  }
}

/** The right connection for where the page runs, or null if Bluetooth is not available here. */
export function availableConnection() {
  if (IPhoneConnection.available()) return new IPhoneConnection();
  if (WebBluetoothConnection.available()) return new WebBluetoothConnection();
  return null;
}
