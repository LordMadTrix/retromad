import { describe, it, expect } from 'vitest';
import { raisonLisibleEchecLancement } from '../utils/launchError';

describe('launchError — raison lisible d’un échec de lancement', () => {
  it('exécutable d’émulateur introuvable : raison « pas installé », sans le chemin brut', () => {
    const brut =
      'L\'exécutable "D:\\DEV\\RetroMad-Portable\\public\\emulators\\retroarch\\retroarch.exe" est introuvable. Installez RetroArch (Natif) ou configurez son chemin dans les paramètres.';
    const raison = raisonLisibleEchecLancement(brut);
    expect(raison).toContain("L'émulateur n'est pas installé");
    expect(raison).not.toContain('D:\\');
    expect(raison).not.toContain('retroarch.exe');
  });

  it('fichier ROM introuvable', () => {
    const raison = raisonLisibleEchecLancement('Fichier ROM introuvable : D:\\roms\\nes\\jeu.nes');
    expect(raison).toContain('Le fichier du jeu est introuvable');
    expect(raison).not.toContain('D:\\');
  });

  it('système inconnu', () => {
    expect(raisonLisibleEchecLancement('Système inconnu : bidule')).toContain(
      "Le système de ce jeu n'est pas reconnu"
    );
  });

  it('échec de démarrage du processus', () => {
    expect(
      raisonLisibleEchecLancement('Impossible de démarrer RetroArch : permission refusée (os error 5)')
    ).toBe("L'émulateur n'a pas pu être lancé.");
  });

  it('message inconnu ou vide : repli générique, jamais le message brut', () => {
    expect(raisonLisibleEchecLancement('quelque chose de technique')).toBe(
      "L'émulateur n'a pas pu démarrer."
    );
    expect(raisonLisibleEchecLancement('')).toBe("L'émulateur n'a pas pu démarrer.");
    expect(raisonLisibleEchecLancement(null)).toBe("L'émulateur n'a pas pu démarrer.");
    expect(raisonLisibleEchecLancement(undefined)).toBe("L'émulateur n'a pas pu démarrer.");
  });
});
