//! Données patrimoniales embarquées dans le binaire Rust (119 systèmes, 19 firmes, BIOS, émulateurs).

use crate::models::{BiosDefinition, Company, EmulatorProfile, System};
use std::sync::OnceLock;

static SYSTEMS_RAW: &str = include_str!("../data/systems.json");
static COMPANIES_RAW: &str = include_str!("../data/companies.json");
static BIOS_RAW: &str = include_str!("../data/bios.json");
static EMULATORS_RAW: &str = include_str!("../data/emulators.json");

static SYSTEMS_CACHE: OnceLock<Vec<System>> = OnceLock::new();
static COMPANIES_CACHE: OnceLock<Vec<Company>> = OnceLock::new();
static BIOS_CACHE: OnceLock<Vec<BiosDefinition>> = OnceLock::new();
static EMULATORS_CACHE: OnceLock<Vec<EmulatorProfile>> = OnceLock::new();

pub fn builtin_systems() -> &'static [System] {
    SYSTEMS_CACHE.get_or_init(|| {
        serde_json::from_str(SYSTEMS_RAW)
            .expect("Impossible de désérialiser data/systems.json embarqué")
    })
}

pub fn builtin_companies() -> &'static [Company] {
    COMPANIES_CACHE.get_or_init(|| {
        serde_json::from_str(COMPANIES_RAW)
            .expect("Impossible de désérialiser data/companies.json embarqué")
    })
}

pub fn builtin_bios_definitions() -> &'static [BiosDefinition] {
    BIOS_CACHE.get_or_init(|| {
        serde_json::from_str(BIOS_RAW)
            .expect("Impossible de désérialiser data/bios.json embarqué")
    })
}

pub fn builtin_emulators() -> &'static [EmulatorProfile] {
    EMULATORS_CACHE.get_or_init(|| {
        serde_json::from_str(EMULATORS_RAW)
            .expect("Impossible de désérialiser data/emulators.json embarqué")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_donnees_embarquees_completes() {
        let systems = builtin_systems();
        let companies = builtin_companies();
        let bios = builtin_bios_definitions();
        let emus = builtin_emulators();

        assert!(systems.len() >= 100, "Au moins 100 consoles doivent être embarquées");
        assert!(companies.len() >= 15, "Les firmes historiques doivent être embarquées");
        assert!(bios.len() >= 10, "Les définitions BIOS doivent être embarquées");
        assert!(emus.len() >= 15, "Les profils d'émulateurs doivent être embarqués");

        // Vérifier que les expositions muséales sont bien rattachées à toutes les consoles
        assert!(
            systems.iter().all(|s| s.museum.is_some()),
            "Chaque console doit posséder son exposition muséale"
        );
    }
}
