# Building the iPhone app on Windows

The iPhone app is a small Swift shell (`eeg-iphone/ios/`: WKWebView + CoreBluetooth + files) around the web page
(`eeg-iphone/web/`). It is built on **Windows** with [xtool](https://github.com/xtool-org/xtool), a cross-platform
replacement for Xcode, running in **WSL (Ubuntu)**. No Mac is needed.

Versions that worked: Windows 11, WSL2 with Ubuntu 24.04, Swift 6.4 (installed with swiftly), xtool 2.0.0-beta.2,
the iOS SDK extracted from Xcode 27.1 (`.xip`), an iPhone with iOS 27.

## 1. Ubuntu, Swift and xtool

```powershell
wsl --install -d Ubuntu-24.04
```

Then, from PowerShell (replace `<path>` with where you cloned this repository, e.g. `c/Users/me/eeg-lab`):

```powershell
wsl -d Ubuntu-24.04 -- bash /mnt/<path>/eeg-iphone/tools/prepare_ubuntu.sh system
wsl -d Ubuntu-24.04 -- bash /mnt/<path>/eeg-iphone/tools/prepare_ubuntu.sh swift
wsl -d Ubuntu-24.04 -- bash /mnt/<path>/eeg-iphone/tools/prepare_ubuntu.sh xtool
wsl -d Ubuntu-24.04 -- bash /mnt/<path>/eeg-iphone/tools/prepare_ubuntu.sh check
```

`system` installs the Ubuntu packages (it asks for the Ubuntu password); `swift` and `xtool` install in your home
without a password; `check` tells what is still missing. The script can be run again: it skips what is there.

## 2. The iOS SDK

Download **Xcode as a `.xip`** from https://developer.apple.com/download/all/ (free Apple account). xtool accepts only
`.xip` files (not `.aea`). Then, in Ubuntu:

```bash
xtool sdk install /mnt/c/Users/<user>/Downloads/Xcode_<version>.xip
```

The SDK does not need an Apple ID; signing and installing do.

## 3. Apple ID

```bash
xtool auth login --mode password
```

Type the password and the verification code **in your own terminal**. With a free Apple ID the installed app
**expires after 7 days** (and at most 3 such apps can be on the phone): reinstall it once a week. The paid Apple
Developer Program removes this limit.

## 4. Seeing the iPhone from WSL

The xtool guide uses `usbipd`. A simpler way that worked:

1. Install the **Apple Devices** app for Windows (Microsoft Store). It runs Apple's USB service on
   `127.0.0.1:27015`.
2. Put WSL networking in **mirrored** mode: in `%USERPROFILE%\.wslconfig`

   ```ini
   [wsl2]
   networkingMode=mirrored
   ```

   then `wsl --shutdown`.
3. In Ubuntu, add to `~/.profile`:

   ```bash
   export USBMUXD_SOCKET_ADDRESS=127.0.0.1:27015
   ```

Connect the iPhone with the cable, unlock it and choose **Trust**. `ideviceinfo` in Ubuntu should now show the
phone.

## 5. Build and install

```powershell
wsl -d Ubuntu-24.04 -- bash /mnt/<path>/eeg-iphone/tools/install_iphone.sh install
```

The script copies `ios/` and `web/` into `~/eeg-iphone-build` inside Ubuntu (building on `/mnt/c` is very slow) and
runs `xtool dev run --usb`. `install_iphone.sh build` only builds.

The first time, on the iPhone:

- Settings › General › VPN & Device Management → trust your developer account;
- Settings › Privacy & Security › **Developer Mode** → on (the phone restarts).

## Notes

- When starting xtool from a script, do not redirect its input from `/dev/null`: it crashes (`epoll_ctl ... Operation
  not permitted`). The install script gives it an empty pipe instead.
- The app asks for the Bluetooth permission the first time you press **Connect**. The board accepts one connection
  at a time: close Chords on the PC first.
- Recordings and sessions are in the Files app › On My iPhone › EEG Lab.
- The interface follows the first preferred language of the iPhone (Italian or English); the Swift shell passes it to
  the page as `window.eeglabLanguage`.
