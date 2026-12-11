# Safety

This project connects electrodes to your skin. Keep it safe and keep it honest.

## Electrical safety

- **Never wear electrodes while the board is connected by USB to a computer that is plugged into the mains.**
  A fault in the charger or the computer could reach your body through the electrodes.
- Record over **Bluetooth**, with the board running on its battery.
- Unplug the laptop charger while recording: it is safer and it also reduces the 50/60 Hz mains hum.
- Do not charge the board while you are wearing the electrodes.
- Do not use damaged cables, a swollen battery or a board that gets hot.

## Flashing light (SSVEP LED)

The "Virtual LED (flashing light)" app shows a square that flashes at about 15 times per second.
**Do not use it if you or your family have a history of epilepsy or photosensitivity.** The app asks for a
confirmation before it starts. Stop immediately if you feel unwell.

## Skin

- Pre-gelled electrodes are single use: a dried pad gives a bad signal and can irritate the skin.
- Clean the skin with a little alcohol or water before putting electrodes or the headband on.
- Stop if the skin gets red or itchy.

## Not a medical device

- Nothing in this repository is a medical device, and nothing here can diagnose, treat or rule out any condition.
- The board measures **raw ADC counts**, not calibrated microvolts. Compare your own sessions with each other, not
  with published studies or clinical norms.
- The "states" of the Analysis section (calm, active mind, drowsiness…) are estimates relative to your own usual
  values, not measurements of concentration.
- The theta/beta ratio is not a reliable diagnostic marker for attention disorders. If you are worried about your
  health, talk to a doctor.
