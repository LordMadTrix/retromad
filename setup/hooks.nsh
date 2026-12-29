; Hooks NSIS pour l'installeur RetroMad (Tauri les inclut dans le
; script genere). Le dossier public\donnees est cree par
; l'application a l'execution, hors de l'inventaire de
; l'installeur : le desinstalleur standard supprime bien tous les
; fichiers, mais peut laisser l'arborescence vide de donnees si
; elle etait encore verrouillee pendant sa passe. On la retire
; explicitement en fin de desinstallation, puis le dossier
; d'installation lui-meme s'il est devenu vide.
!macro NSIS_HOOK_POSTUNINSTALL
  RMDir /r "$INSTDIR\public\donnees"
  RMDir "$INSTDIR\public"
  RMDir "$INSTDIR"
!macroend
