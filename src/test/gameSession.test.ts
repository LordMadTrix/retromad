import { describe, it, expect, vi } from 'vitest';
import {
  GAME_SESSION_ENDED_EVENT,
  notifyGameSessionEnded,
  onGameSessionEnded,
} from '../utils/gameSession';

describe('gameSession — fin de session de jeu', () => {
  it('notifie les écouteurs abonnés', () => {
    const handler = vi.fn();
    const off = onGameSessionEnded(handler);
    notifyGameSessionEnded();
    expect(handler).toHaveBeenCalledTimes(1);
    off();
  });

  it('la désinscription arrête les notifications', () => {
    const handler = vi.fn();
    const off = onGameSessionEnded(handler);
    off();
    notifyGameSessionEnded();
    expect(handler).not.toHaveBeenCalled();
  });

  it('plusieurs écouteurs indépendants sont tous prévenus', () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = onGameSessionEnded(a);
    const offB = onGameSessionEnded(b);
    notifyGameSessionEnded();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    offA();
    offB();
  });

  it("l'événement émis porte le nom du contrat", () => {
    const recu: string[] = [];
    const listener = (e: Event) => recu.push(e.type);
    window.addEventListener(GAME_SESSION_ENDED_EVENT, listener);
    notifyGameSessionEnded();
    window.removeEventListener(GAME_SESSION_ENDED_EVENT, listener);
    expect(recu).toEqual(['retromad:game-session-ended']);
  });
});
