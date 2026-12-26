; Fusely NSIS installer hooks (included by Tauri's NSIS template).
; Registers the browser native messaging host and the magnet: link handler for the
; current user, and removes them again on uninstall.

; Show the install log on the progress page instead of hiding it behind "Show details".
ShowInstDetails show

; The browser keeps the native messaging host running while the extension is connected, which
; locks fusely-native-host.exe. Stop it before files are replaced or removed; the extension
; reconnects on its own afterwards. Copies moved aside by an earlier update (see below) go too.
!macro PRISM_STOP_HOST
  DetailPrint "Stopping the browser helper..."
  nsExec::ExecToLog '"$SYSDIR\taskkill.exe" /F /IM fusely-native-host.exe'
  Sleep 300
  Delete "$INSTDIR\fusely-native-host.old*.exe"
!macroend

; The extension starts the host again with its next message, often before the installer gets
; to the file, and writing it then fails ("Error opening file for writing"). Windows lets a
; running program be renamed, so a host that is still there is moved aside and the new one is
; written under its name. The moved copy is deleted by the next update or uninstall.
!macro PRISM_FREE_HOST_FILE
  ClearErrors
  Delete "$INSTDIR\fusely-native-host.exe"
  ${If} ${Errors}
    StrCpy $R9 0
    ${Do}
      IntOp $R9 $R9 + 1
    ${LoopWhile} ${FileExists} "$INSTDIR\fusely-native-host.old$R9.exe"
    DetailPrint "The browser helper is in use; moving it aside."
    Rename "$INSTDIR\fusely-native-host.exe" "$INSTDIR\fusely-native-host.old$R9.exe"
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro PRISM_STOP_HOST
  !insertmacro PRISM_FREE_HOST_FILE
!macroend

!macro NSIS_HOOK_POSTINSTALL
  DetailPrint "Registering browser integration..."
  nsExec::ExecToLog '"$INSTDIR\fusely-native-host.exe" register'
  WriteRegStr HKCU "Software\Classes\magnet" "" "URL:Magnet link"
  WriteRegStr HKCU "Software\Classes\magnet" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\magnet\DefaultIcon" "" "$INSTDIR\fusely.exe,0"
  WriteRegStr HKCU "Software\Classes\magnet\shell\open\command" "" '"$INSTDIR\fusely.exe" "%1"'
  ; Windows offers only registered applications in "Select an app to open this 'magnet' link"
  ; and in Default apps, once another program has claimed magnet links (#197): Fusely's own
  ; ProgID, its capabilities, and its entry in RegisteredApplications.
  WriteRegStr HKCU "Software\Classes\Fusely.Magnet" "" "Magnet link"
  WriteRegStr HKCU "Software\Classes\Fusely.Magnet" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\Fusely.Magnet\DefaultIcon" "" "$INSTDIR\fusely.exe,0"
  WriteRegStr HKCU "Software\Classes\Fusely.Magnet\shell\open\command" "" '"$INSTDIR\fusely.exe" "%1"'
  WriteRegStr HKCU "Software\Fusely\Capabilities" "ApplicationName" "Fusely"
  WriteRegStr HKCU "Software\Fusely\Capabilities" "ApplicationDescription" "Download manager for files, videos and torrents"
  WriteRegStr HKCU "Software\Fusely\Capabilities" "ApplicationIcon" "$INSTDIR\fusely.exe,0"
  WriteRegStr HKCU "Software\Fusely\Capabilities\URLAssociations" "magnet" "Fusely.Magnet"
  WriteRegStr HKCU "Software\RegisteredApplications" "Fusely" "Software\Fusely\Capabilities"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DetailPrint "Removing browser integration..."
  nsExec::ExecToLog '"$INSTDIR\fusely-native-host.exe" unregister'
  !insertmacro PRISM_STOP_HOST
  ; Only remove the magnet handler if it still points at this installation.
  ReadRegStr $0 HKCU "Software\Classes\magnet\shell\open\command" ""
  StrCmp $0 '"$INSTDIR\fusely.exe" "%1"' 0 +2
    DeleteRegKey HKCU "Software\Classes\magnet"
  ; Fusely's registration as a magnet handler (#197), when it belongs to this installation.
  ReadRegStr $0 HKCU "Software\Classes\Fusely.Magnet\shell\open\command" ""
  StrCmp $0 '"$INSTDIR\fusely.exe" "%1"' 0 +4
    DeleteRegKey HKCU "Software\Classes\Fusely.Magnet"
    DeleteRegKey HKCU "Software\Fusely\Capabilities"
    DeleteRegValue HKCU "Software\RegisteredApplications" "Fusely"
!macroend
