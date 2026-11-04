# Synra Touchpad

Use your phone as a touchpad for a computer running Synra.
The plugin `@synra-plugin/touchpad` provides a mobile page and a Rust/Wasm gesture recognizer;
the host handles the connection, computer consent and native input.

## Gestures

| Gesture | Action |
| --- | --- |
| Slide one finger | Move the pointer |
| Tap one finger | Left click |
| Slide two fingers | Scroll |
| Tap two fingers | Right click |
| Double tap, then hold and move | Drag |

Windows is the current native pointer receiver. Other receiving platforms explicitly refuse unsupported control.

## Connect

1. Run compatible Synra hosts and Touchpad 0.2 on both devices.
2. Pair the devices, review the plugin's permissions and enable it.
3. Open the plugin on the phone, choose an online computer and connect.
4. Allow this session on the computer before using the touch surface.

The computer always offers Stop. Cancellation, leaving the page, backgrounding, a lost connection or withdrawn permissions end control.
Android's host return bar and system Back take you back to Synra.

Device pairing, plugin approval and permission grants do not automatically approve a control session.
The current device link uses plain TCP; use a trusted local network.

## Build and contribute

[CONTRIBUTING.md](./CONTRIBUTING.md) documents the pinned toolchain, SDK/CLI alignment, gesture contract and validation boundaries.
Automated package checks exercise the production control chain with a recording pointer adapter; physical device behavior needs separate acceptance.

[Plugin guide](https://synra-app.dev/plugins/getting-started) · [Application](https://github.com/synra-rs/synra-app) · [Issues](https://github.com/synra-rs/synra-plugin-touchpad/issues)

## License

MIT
