//! Small synchronous ABI. The host writes UTF-8 into the reserved buffer, calls
//! calculate, and reads the result before the next reserve. Rust owns both buffers.
use crate::{solve_json, MAX_INPUT_BYTES};
use std::cell::RefCell;

thread_local! {
    static INPUT:RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static OUTPUT:RefCell<String> = const { RefCell::new(String::new()) };
}

#[no_mangle]
pub extern "C" fn reserve(length: usize) -> *mut u8 {
    INPUT.with_borrow_mut(|data| {
        if length > MAX_INPUT_BYTES {
            data.clear();
            return std::ptr::null_mut();
        }
        data.resize(length, 0);
        data.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn calculate() -> *const u8 {
    let result = INPUT
        .with_borrow(|bytes| solve_json(bytes))
        .unwrap_or_else(|message| serde_json::json!({"error":message}).to_string());
    OUTPUT.with_borrow_mut(|data| {
        *data = result;
        data.as_ptr()
    })
}

#[no_mangle]
pub extern "C" fn output_length() -> usize {
    OUTPUT.with_borrow(String::len)
}
