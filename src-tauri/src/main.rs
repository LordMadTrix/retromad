// Masquer la fenêtre console sous Windows en mode production (release)
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    retromad_lib::run();
}
