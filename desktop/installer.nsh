!macro customInit
  nsExec::ExecToLog 'taskkill /F /T /IM caveqis-engine.exe'
  Sleep 400
!macroend

!macro customUnInit
  nsExec::ExecToLog 'taskkill /F /T /IM caveqis-engine.exe'
  Sleep 400
!macroend
