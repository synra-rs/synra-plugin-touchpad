# Synra Touchpad

Phone touchpad plugin for Synra, with the identity `@synra-plugin/touchpad`.

The mobile Vue page sends complete contact snapshots to the stateful Rust/Wasm action.
The Rust recognizer produces relative movement, scrolling, left clicks, right two-finger
taps and double-tap hold to drag. The host carries these intentions over the existing peer
link to a separately approved, leased native pointer session. Windows is the first receiving
backend; unsupported computers refuse the request explicitly.

Install the updated host and Touchpad 0.2 on both devices. Pair them, approve the plugin's
listed permissions and enable it. On the phone, choose the computer and connect. The computer
must allow **this session** before the touch surface becomes active. Pairing, installing or
granting the plugin never automatically approves remote control. The receiving host always
offers Stop; cancellation, backgrounding, disconnection and revoked grants end control.

Android hosts provide a native “返回 Synra” bar and system Back outside the plugin document.
The plugin does not replace or copy the host's navigation or permission dialogs.

## Development

Rust is pinned in `rust-toolchain.toml`. The SDK Git revision in Cargo.toml and author CLI
revision in `.github/workflows/checks.yml` must agree, with a committed Cargo.lock. Check out
that same core revision in the sibling `synra-rust-core` directory before installing its CLI.

```sh
cargo fmt --all --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo clippy --locked --target wasm32-unknown-unknown -- -D warnings
cargo install --path ../synra-rust-core/tools/synra-plugin-cli --locked
pnpm install --frozen-lockfile
pnpm run lint
pnpm run check
pnpm test
synra-plugin build
synra-plugin verify --dir dist
git diff --exit-code -- Cargo.lock
```

The CLI converts the SDK-generated module to a real component and verifies its binary ABI
and manifest. `plugin.wasm` and Cargo output are ignored. CI checks development artifacts
without releasing or publishing packages.

## Recognizer contract

- Feed complete snapshots of at most two contacts with stable ids, CSS-pixel coordinates and
  one controller's monotonic milliseconds; include stationary frames to detect a held second tap.
- Thresholds are centralized in `gestures.rs`: tap 250 ms, double-tap interval 300 ms,
  second-tap hold 120 ms, movement 8 px and maximum double-tap separation 24 px.
- Motion accumulates sub-threshold displacement; scrolling follows the two-contact centroid.
  Reordering contacts is harmless. Lifting two fingers sequentially still produces one right tap.
- A drag emits left down before motion and releases once on lift or cancel. Adding a finger
  during a drag releases and suppresses input until all contacts lift.
- Invalid contacts, replaced ids and clock reversal cancel the gesture; dispatch cleanup
  commands even when a step also contains a refusal. A new session starts with a fresh recognizer.
- Call `cancel()` on target changes, pointer cancellation, backgrounding, disconnection,
  permission revocation and plugin stop/update. This is an intention; receiver-side button
  release and lease expiry must work independently of the controller.

## Input boundary and verification

`device:input` gates the headless host import; the host also checks the concrete `device:send`
target. `platform:control-pointer` is separate receiver authority declared in the WIT contract.
Every packet binds the Hello peer, full plugin identity, session, grant generation and strict
sequence. A bounded queue sums relative deltas without crossing a button boundary. The sender
runs at most 60 Hz, sends 250 ms heartbeats and renews a short visible-page lease; the receiver
releases its owned buttons on exit and after 1 s without valid input. It never retries clicks.

Native gesture/controller tests, Vue tests and `synra-plugin verify` exercise different layers.
The app's opt-in `touchpad-plugin-tests` gate installs the actual `.synra` package, activates
Wasm, invokes the production UI RPC, obtains host consent and drives both ends over TCP.
Its ordinary pointer adapter records effects; that is not proof of physical mouse injection.

Validate all five gestures on an actual phone and computer, including disconnect and cancel
while dragging. Record platform/network/load and sample-to-execution-ack RTT percentiles using
one monotonic clock; do not subtract unsynchronized device clocks for one-way latency.

See [the full official-plugin contract](https://github.com/synra-rs/design-docs/blob/main/29-official-plugins.md).
