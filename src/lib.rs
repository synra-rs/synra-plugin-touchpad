//! Touchpad plugin entry point; native input remains a host responsibility.

#![forbid(unsafe_code)]

#[cfg(target_arch = "wasm32")]
mod guest;

#[cfg(any(test, target_arch = "wasm32"))]
mod controller;
pub mod gestures;
#[cfg(any(test, target_arch = "wasm32"))]
mod page;
