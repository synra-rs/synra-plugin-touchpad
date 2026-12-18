# Developing Touchpad

Use the toolchain in `rust-toolchain.toml` and the same SDK and CLI revision as CI.
The native component supplies both the page and gesture recognizer. Synra renders
all controls, owns the input session and checks permission on each endpoint.

```sh
cargo fmt --all --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo clippy --locked --target wasm32-unknown-unknown -- -D warnings
cargo install synra-plugin-cli --git https://github.com/synra-rs/synra-core.git --rev 5c8688f63334c32fd4e0d24b382e875b75351b0b --locked
synra-plugin build
synra-plugin verify --dir dist
synra-plugin pack --dir dist --out dist/touchpad.synra
git diff --exit-code -- Cargo.lock
```

## Capture contract

- Only a fresh foreground page can open a session through a user interaction. The mobile
  picker filters to paired computers, disables offline candidates and confirms a stable ID.
- A `GestureSurface` names the proposed peer and accepts at most two contacts. The host
  starts sampling only after desktop consent. The first active sample may update the
  last-used peer ID when local storage is allowed. This preference cannot initiate control.
- `gestures.sample` carries 1–8 ordered snapshots. IDs cover merged moves. Convert each
  timestamp from monotonic microseconds to whole milliseconds once, at the recognizer.
  Return the optional hold deadline in microseconds. Leave scheduling to Synra.
- Coordinates use logical pixels. A tap lasts up to 250 ms. Double taps are at most 300 ms
  and 24 pixels apart. The second contact becomes a drag after a 120 ms hold. The movement
  threshold is 8 pixels. Two-finger scrolling follows the centroid regardless of ID order.
- The host supplies the final position before each lift. On cancellation, stop independently
  of guest progress. A new connection starts with a new recognizer and sample sequence.
- `input-session` remains capability-gated. A successful frame submission is not proof of
  a remote effect. The host owns receipts and lease renewal. Never persist touch coordinates.

Run the native Synra host replay with `SYNRA_TOUCHPAD_WASM` pointing to the freshly built
`dist/plugin.wasm`. Real Android lifecycle, network and pointer behavior require a separate
test with an approved Windows desktop.
