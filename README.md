# Synra Touchpad

Use a device with a gesture surface and the input adapter to control a paired pointer receiver.
The plugin `@synra-plugin/touchpad` provides a native view and a Rust/Wasm gesture recognizer.
The host handles the connection, local permissions and native input.

The current development build has been tested with synthetic traces, the real Wasm
component and a loopback recording receiver. Android foreground capture is integrated.
Pointer output and live control still need physical-device checks.

## Check the target device

After selecting a device, tap **检查对端安装与权限…** to check Touchpad and
its pointer permission. This opens no input session. A missing installation
offers a sync request. Accepting installs and enables the plugin with available
permissions on that device. A timeout leaves the result unknown.
Return to the controls and request a session explicitly. The check is unavailable
during capture.

## Gestures

| Gesture | Action |
| --- | --- |
| Slide one finger | Move the pointer |
| Tap one finger | Left click |
| Slide two fingers | Scroll |
| Tap two fingers | Right click |
| Double tap, then hold and move | Drag |

Windows is the current native pointer receiver. Other receiving platforms explicitly refuse unsupported control.

## Intended connection flow

1. Use the same freshly built Touchpad package in both native Synra hosts.
2. Pair the devices and confirm installation once on each device.
3. Open the plugin on the controller, choose an online device and connect.
4. Use the touch surface. Press Esc in Synra to stop control.

On the receiver, use Stop or Esc to terminate control. Selecting the last used device still requires an explicit request.

The plugin needs local pointer access and a paired device. No per-session prompt is shown.
The current device link uses plain TCP. Use a trusted local network.

## Build and contribute

[CONTRIBUTING.md](./CONTRIBUTING.md) documents the pinned toolchain, SDK/CLI alignment, gesture contract and validation boundaries.
Automated package checks exercise the production control chain with a recording pointer adapter. Physical device behavior needs separate acceptance.

[Plugin guide](https://synra-app.dev/plugins/getting-started) · [Application](https://github.com/synra-rs/synra) · [Issues](https://github.com/synra-rs/synra-plugin-touchpad/issues)

## License

MIT
