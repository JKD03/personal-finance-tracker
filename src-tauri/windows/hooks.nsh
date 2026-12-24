; finance_tracker installer hook.
; Program files go to %LOCALAPPDATA%\Programs\finance_tracker, apart from the data folder
; %LOCALAPPDATA%\finance_tracker.
!macro NSIS_HOOK_PREINSTALL
  ${If} $INSTDIR == "$LOCALAPPDATA\finance_tracker"
    StrCpy $INSTDIR "$LOCALAPPDATA\Programs\finance_tracker"
  ${EndIf}
  CreateDirectory "$INSTDIR"
  SetOutPath "$INSTDIR"
!macroend
