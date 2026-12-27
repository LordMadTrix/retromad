export * from './core';
export * from './tauri';
export * from './guard';
export * from './retroFeatures';
export * from './extendedFeatures';

// Résolution explicite des noms définis dans plusieurs modules :
// - ScrapeProgress / ExtensionProgress : la forme « API Tauri » fait foi via le
//   barrel (alignée sur le payload Rust ScrapeProgressPayload, models.rs).
// - UserProfile / NomadBackupPackage / HandheldOverlayConfig : la forme
//   « fonctionnalités étendues » est celle utilisée par l'application.
export type { ExtensionProgress, ScrapeProgress } from './tauri';
export type {
  HandheldOverlayConfig,
  NomadBackupPackage,
  UserProfile,
} from './extendedFeatures';
