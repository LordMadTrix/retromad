/**
 * Traduit un message d'échec de lancement venu du backend (technique :
 * chemins complets, noms de fichiers système…) en raison lisible pour
 * l'utilisateur, affichée dans le bandeau « Le jeu n'a pas pu
 * démarrer ». Aucun jargon brut n'est recopié tel quel.
 */
export function raisonLisibleEchecLancement(message: string | null | undefined): string {
  const m = (message ?? '').toLowerCase();
  if (!m) return "L'émulateur n'a pas pu démarrer.";
  if (m.includes('fichier rom introuvable')) {
    return 'Le fichier du jeu est introuvable sur le disque : il a peut-être été déplacé ou supprimé.';
  }
  if (m.includes('système inconnu') || m.includes('systeme inconnu')) {
    return "Le système de ce jeu n'est pas reconnu par l'application.";
  }
  if (m.includes('exécutable') || m.includes('executable') || m.includes('est introuvable')) {
    return "L'émulateur n'est pas installé ou reste introuvable sur cette machine. Installez-le depuis la page Émulateurs, ou vérifiez son chemin dans les réglages.";
  }
  if (m.includes('impossible de démarrer')) {
    return "L'émulateur n'a pas pu être lancé.";
  }
  return "L'émulateur n'a pas pu démarrer.";
}
