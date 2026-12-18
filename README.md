# Synra Touchpad

Use your phone as a touchpad for a computer running Synra.
The plugin `@synra-plugin/touchpad` provides a native view and a Rust/Wasm gesture recognizer.
The host handles the connection, computer consent and native input.

The current development build has been tested with synthetic traces, the real Wasm
component and a loopback recording receiver. Android foreground capture and live
control still require host integration and physical-device checks.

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
2. Pair the devices, review the plugin's permissions and enable it.
3. Open the plugin on the phone, choose an online computer and connect.
4. Allow this session on the computer before using the touch surface.

On the computer, use Stop or Esc to terminate control. Selecting the last used computer still requires an explicit request.

Device pairing, plugin approval and permission grants do not automatically approve a control session.
The current device link uses plain TCP; use a trusted local network.

## Build and contribute

[CONTRIBUTING.md](./CONTRIBUTING.md) documents the pinned toolchain, SDK/CLI alignment, gesture contract and validation boundaries.
Automated package checks exercise the production control chain with a recording pointer adapter. Physical device behavior needs separate acceptance.

[Plugin guide](https://synra-app.dev/plugins/getting-started) · [Application](https://github.com/synra-rs/synra) · [Issues](https://github.com/synra-rs/synra-plugin-touchpad/issues)

## License

MIT
