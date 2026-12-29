/**
 * Contrat de fin de session de jeu.
 *
 * La vue thème (moteur RetroFE) voile sa scène au lancement d'un jeu
 * (animation `onGameEnter` du thème : voile plein écran + jaquette mise
 * en avant) et ne la dévoile qu'à la fin de la session (`onGameExit`).
 * Quand la session se déroule dans un processus externe, la fin est
 * détectée par le retour du focus sur la fenêtre. Mais quand le
 * lancement échoue ou bascule sur le lecteur intégré (une modale dans
 * la même fenêtre), le focus ne quitte jamais la fenêtre : sans ce
 * signal explicite, le voile restait collé indéfiniment alors que les
 * menus continuaient de répondre en dessous. L'émetteur (App) prévient
 * donc les vues via cet événement dès qu'une session se termine sans
 * processus externe (échec sec, fermeture du lecteur intégré…).
 */
export const GAME_SESSION_ENDED_EVENT = 'retromad:game-session-ended';

/** Signale la fin d'une session de jeu (échec, lecteur intégré fermé…). */
export function notifyGameSessionEnded(): void {
  window.dispatchEvent(new CustomEvent(GAME_SESSION_ENDED_EVENT));
}

/** Écoute la fin de session ; renvoie la fonction de désinscription. */
export function onGameSessionEnded(handler: () => void): () => void {
  window.addEventListener(GAME_SESSION_ENDED_EVENT, handler);
  return () => window.removeEventListener(GAME_SESSION_ENDED_EVENT, handler);
}
