#ifndef PayloadDir
  #error PayloadDir must point to the Windows release staging folder.
#endif
#ifndef AppVersion
  #error AppVersion must match the version in tauri.conf.json.
#endif

[Setup]
AppId=Fusely.DownloadManager
AppName=Fusely
AppVersion={#AppVersion}
AppPublisher=FUSORS
AppPublisherURL=https://fusors.top
DefaultDirName={autopf}\Fusely
DefaultGroupName=Fusely
DisableProgramGroupPage=yes
PrivilegesRequired=admin
#if VER >= EncodeVer(6,3,0)
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
#else
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
#endif
MinVersion=10.0.17763
OutputBaseFilename=Fusely-{#AppVersion}-x64-Setup
SetupIconFile={#PayloadDir}\fusely.ico
UninstallDisplayIcon={app}\fusely.exe
UninstallDisplayName=Fusely
#if VER >= EncodeVer(6,6,0)
WizardStyle=modern dark includetitlebar
#endif
#if VER < EncodeVer(6,6,0)
WizardStyle=modern
#endif
#if VER >= EncodeVer(6,7,0)
WizardBackColor=black
WizardImageBackColor=black
#endif
; .bmp, because Inno Setup before 6.5.2 cannot read a .png here.
WizardSmallImageFile=wizard-small.bmp
WizardImageFile=wizard-image.bmp
WizardImageStretch=no
WizardSizePercent=110
#ifdef ThinUpdate
DisableDirPage=auto
DisableWelcomePage=yes
DisableReadyPage=no
#endif
Compression=lzma2
SolidCompression=yes
ChangesAssociations=yes
SetupLogging=yes

CloseApplications=yes
CloseApplicationsFilter=fusely.exe
RestartApplications=no
VersionInfoCompany=FUSORS
#ifdef ThinUpdate
VersionInfoDescription=Fusely Update Setup
#else
VersionInfoDescription=Fusely Setup
#endif
VersionInfoProductName=Fusely
VersionInfoVersion={#AppVersion}

[Messages]
#ifdef ThinUpdate
SetupWindowTitle=Fusely Update  {#AppVersion}
ReadyLabel1=Fusely {#AppVersion} is ready to install.
ReadyLabel2a=Choose Update to continue. Your settings and download history will be kept.
ReadyLabel2b=Choose Update to continue. Your settings and download history will be kept.
ButtonInstall=&Update
FinishedHeadingLabel=Fusely has been updated
#else
SetupWindowTitle=Fusely Setup  {#AppVersion}
FinishedHeadingLabel=Fusely is ready
#endif
ErrorTitle=Fusely | Setup error
ApplicationsFound=These applications are using Fusely files. Save any open work, then choose whether to close them automatically.
ApplicationsFound2=These applications are using Fusely files. Save any open work, then choose whether to close them automatically.
CloseApplications=&Close the listed applications and continue
DontCloseApplications=&Leave the applications open
ErrorCloseApplications=Windows could not close every application. Save your work and retry, or cancel to keep the current version.
[Files]
#ifndef ThinUpdate
Source: "{#PayloadDir}\MicrosoftEdgeWebView2RuntimeInstallerX64.exe"; DestDir: "{tmp}"; Flags: dontcopy nocompression
#endif
Source: "{#PayloadDir}\fusely.exe"; DestDir: "{app}"; Flags: ignoreversion
; The GNU build loads WebView2 from this DLL. The MSVC build has it inside fusely.exe.
#ifdef HasWebView2Loader
Source: "{#PayloadDir}\WebView2Loader.dll"; DestDir: "{app}"; Flags: ignoreversion
#endif
Source: "{#PayloadDir}\fusely-native-host.exe"; DestDir: "{app}"; Flags: ignoreversion restartreplace; Check: HostNeedsUpdate
Source: "{#PayloadDir}\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#PayloadDir}\THIRD_PARTY.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#PayloadDir}\extension\*"; DestDir: "{app}\extension"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "README-extension.txt"; DestDir: "{app}\extension"; DestName: "README.txt"; Flags: ignoreversion

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Icons]
Name: "{autoprograms}\Fusely"; Filename: "{app}\fusely.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\Fusely"; Filename: "{app}\fusely.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Registry]
Root: HKA; Subkey: "Software\Classes\Fusely.Magnet"; ValueType: string; ValueData: "Magnet link"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Fusely.Magnet"; ValueType: string; ValueName: "URL Protocol"
Root: HKA; Subkey: "Software\Classes\Fusely.Magnet\DefaultIcon"; ValueType: string; ValueData: "{app}\fusely.exe,0"
Root: HKA; Subkey: "Software\Classes\Fusely.Magnet\shell\open\command"; ValueType: string; ValueData: """{app}\fusely.exe"" ""%1"""
Root: HKA; Subkey: "Software\Classes\Fusely.Torrent"; ValueType: string; ValueData: "BitTorrent file"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Fusely.Torrent\DefaultIcon"; ValueType: string; ValueData: "{app}\fusely.exe,0"
Root: HKA; Subkey: "Software\Classes\Fusely.Torrent\shell\open\command"; ValueType: string; ValueData: """{app}\fusely.exe"" ""%1"""
Root: HKA; Subkey: "Software\Classes\.torrent\OpenWithProgids"; ValueType: string; ValueName: "Fusely.Torrent"; Flags: uninsdeletevalue
Root: HKA; Subkey: "Software\Fusely\Capabilities"; ValueType: string; ValueName: "ApplicationName"; ValueData: "Fusely"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Fusely\Capabilities"; ValueType: string; ValueName: "ApplicationDescription"; ValueData: "Download manager for files, videos and torrents"
Root: HKA; Subkey: "Software\Fusely\Capabilities"; ValueType: string; ValueName: "ApplicationIcon"; ValueData: "{app}\fusely.exe,0"
Root: HKA; Subkey: "Software\Fusely\Capabilities\URLAssociations"; ValueType: string; ValueName: "magnet"; ValueData: "Fusely.Magnet"
Root: HKA; Subkey: "Software\Fusely\Capabilities\FileAssociations"; ValueType: string; ValueName: ".torrent"; ValueData: "Fusely.Torrent"
Root: HKA; Subkey: "Software\RegisteredApplications"; ValueType: string; ValueName: "Fusely"; ValueData: "Software\Fusely\Capabilities"; Flags: uninsdeletevalue

[Run]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "{code:StartupParameters}"; Check: FreshInstall; Flags: runasoriginaluser runhidden waituntilterminated
Filename: "{app}\fusely-native-host.exe"; Parameters: "register"; Flags: runasoriginaluser runhidden waituntilterminated
Filename: "{app}\fusely.exe"; Description: "Launch Fusely"; Flags: runasoriginaluser postinstall nowait skipifsilent
; A silent update (started by the app itself) starts the new version again, in the tray.
Filename: "{app}\fusely.exe"; Parameters: "--background"; Flags: runasoriginaluser postinstall nowait; Check: WizardSilent

[UninstallRun]
Filename: "{app}\fusely-native-host.exe"; Parameters: "unregister"; RunOnceId: "RemoveFuselyHost"; Flags: runhidden waituntilterminated skipifdoesntexist

[Code]
const
  RunKey = 'Software\Microsoft\Windows\CurrentVersion\Run';
  WebView2Key = 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  WebView2Installer = 'MicrosoftEdgeWebView2RuntimeInstallerX64.exe';

var
  RaisedWizard: Boolean;
  WasInstalled: Boolean;
  Accent: TPanel;
  Brand: TNewStaticText;

function RaiseSetupWindow(Wnd: HWND): Boolean;
  external 'SetForegroundWindow@user32.dll stdcall';
function SetupWindowPos(Wnd, InsertAfter: HWND; X, Y, W, H: Integer; Flags: Cardinal): Boolean;
  external 'SetWindowPos@user32.dll stdcall';

#if VER >= EncodeVer(6,3,0)
function HostNeedsUpdate: Boolean;
var
  Path: String;
begin
  Path := ExpandConstant('{app}\fusely-native-host.exe');
  Result := True;
  if FileExists(Path) then
    try
      Result := CompareText(GetSHA256OfFile(Path), '{#GetSHA256OfFile(PayloadDir + "\fusely-native-host.exe")}') <> 0;
    except
      Result := True;
    end;
end;
#else
{ An older compiler has no file hash: the helper is always replaced. }
function HostNeedsUpdate: Boolean;
begin
  Result := True;
end;
#endif

function FreshInstall: Boolean;
begin
  Result := not WasInstalled;
end;


{ DESIGN.md: black window, one red accent line, Inter or the Segoe UI fallback. }
procedure InitializeWizard;
begin
  WizardForm.Font.Name := 'Segoe UI';
  WizardForm.Font.Size := 10;
  Accent := TPanel.Create(WizardForm);
  Accent.Parent := WizardForm;
  Accent.SetBounds(0, WizardForm.Bevel.Top, WizardForm.ClientWidth, ScaleY(3));
  Accent.BevelOuter := bvNone;
  Accent.Color := $003119DC; // --accent-solid #dc1931
  Accent.BringToFront;
  Brand := TNewStaticText.Create(WizardForm);
  Brand.Parent := WizardForm;
  Brand.Font.Name := 'Segoe UI';
  Brand.Font.Size := 11;
  Brand.Font.Style := [fsBold];
  Brand.Font.Color := $006352FF; // --accent #ff5263
  Brand.Caption := 'FUSELY   /   {#AppVersion}';
  Brand.Left := ScaleX(16);
  Brand.Top := WizardForm.NextButton.Top + (WizardForm.NextButton.Height - Brand.Height) div 2;
  WizardForm.PageNameLabel.Font.Color := $00F4EEEC;      // --text-primary #eceef4
  WizardForm.FinishedHeadingLabel.Font.Color := $00F4EEEC;
  WizardForm.WelcomeLabel1.Font.Color := $00F4EEEC;
  WizardForm.WelcomeLabel2.Font.Color := $00B5A7A3;      // --text-secondary #a3a7b5
  WizardForm.FinishedLabel.Font.Color := $00B5A7A3;
  WizardForm.PageDescriptionLabel.Font.Color := $00B5A7A3;
end;

function CanAskFusely: Boolean;
var
  Hi, Lo: Cardinal;
begin
  Result := False;
  if CompareText(ExpandConstant('{app}'), ExpandConstant('{autopf}\Fusely')) <> 0 then Exit;
  if not CheckForMutexes('dev.fusely.manager-sim') then Exit;
  if GetVersionNumbers(ExpandConstant('{app}\fusely.exe'), Hi, Lo) then
    Result := Hi >= $00050001;
end;

procedure CurPageChanged(Page: Integer);
begin
  if not WizardSilent and not RaisedWizard then begin
    RaisedWizard := True;
    // Keep the window size and position. Drop topmost immediately after showing.
    SetupWindowPos(WizardForm.Handle, -1, 0, 0, 0, 0, $0043);
    SetupWindowPos(WizardForm.Handle, -2, 0, 0, 0, 0, $0003);
    RaiseSetupWindow(WizardForm.Handle);
  end;
  if (Page = wpReady) and CanAskFusely then begin
    WizardForm.NextButton.Caption := '&Close and update';
    WizardForm.ReadyLabel.Caption := 'Fusely is running. Choose Close and update to save download progress and close Fusely automatically.';
  end;
end;

function NextButtonClick(Page: Integer): Boolean;
var
  Code, N: Integer;
begin
  Result := True;
  if (Page = wpReady) and not WizardSilent and CanAskFusely then begin
    if ExecAsOriginalUser(ExpandConstant('{app}\fusely.exe'), '--exit-for-update',
      ExpandConstant('{app}'), SW_HIDE, ewNoWait, Code) then
      for N := 1 to 50 do begin
        if not CheckForMutexes('dev.fusely.manager-sim') then Break;
        Sleep(100);
      end;
  end;
end;

{ Run in the original user's profile, even when Setup elevated using another account. }
function StartupParameters(Param: String): String;
var
  AppExe: String;
begin
  AppExe := ExpandConstant('{app}\fusely.exe');
  StringChangeEx(AppExe, '''', '''''', True);
  Result := '-NoProfile -NonInteractive -Command "' +
    '$ErrorActionPreference = ''Stop''; ' +
    '$key = ''HKCU:\' + RunKey + '''; ' +
    '$quote = [string][char]34; ' +
    'if (!(Test-Path -LiteralPath $key)) { New-Item -Path $key | Out-Null }; ' +
    'New-ItemProperty -LiteralPath $key -Name Fusely -PropertyType String ' +
    '-Value ($quote + ''' + AppExe + ''' + $quote + '' --background'') -Force | Out-Null"';
end;

function MachineWebView2Present(const Root: Integer): Boolean;
var
  Version: String;
  RelativeExe: String;
begin
  Result := False;
  if RegQueryStringValue(Root, WebView2Key, 'pv', Version)
    and (Version <> '') and (Version <> '0.0.0.0') then
  begin
    RelativeExe := '\Microsoft\EdgeWebView\Application\' + Version + '\msedgewebview2.exe';
    Result := FileExists(ExpandConstant('{commonpf32}') + RelativeExe)
      or FileExists(ExpandConstant('{commonpf64}') + RelativeExe);
  end;
end;

function HasWebView2(): Boolean;
begin
  Result := MachineWebView2Present(HKLM32) or MachineWebView2Present(HKLM64);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  WasInstalled := FileExists(ExpandConstant('{app}\fusely.exe'));
  Result := '';
  if HasWebView2() then
    Exit;

  Result := 'Fusely could not install the included Microsoft Edge WebView2 Runtime.';
  try
#ifdef ThinUpdate
    Result := 'Install WebView2 or use the full Fusely setup to continue.';
    Exit;
#else
    ExtractTemporaryFile(WebView2Installer);
    if Exec(ExpandConstant('{tmp}\') + WebView2Installer, '/silent /install', '', SW_HIDE,
      ewWaitUntilTerminated, ResultCode) then
    begin
      Log(Format('Bundled WebView2 installer exited with code %d.', [ResultCode]));
      if HasWebView2() then
        Result := ''
      else if (ResultCode = 1641) or (ResultCode = 3010) then
      begin
        NeedsRestart := True;
        Result := 'Restart Windows to finish installing WebView2, then run Fusely Setup again.';
      end
      else
        Result := Result + Format(' WebView2 exit code %d.', [ResultCode]);
    end
    else
      Log(Format('Could not start bundled WebView2 installer: %d.', [ResultCode]));
#endif
  except
    Log(GetExceptionMessage());
  end;
end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
var
  Command: String;
begin
  if (Step = usUninstall) and RegQueryStringValue(HKCU, RunKey, 'Fusely', Command)
    and (CompareText(Command, '"' + ExpandConstant('{app}\fusely.exe') + '" --background') = 0) then
    RegDeleteValue(HKCU, RunKey, 'Fusely');
end;


