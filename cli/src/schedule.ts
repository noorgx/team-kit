/** Hourly `teamkit update` on each OS. Printed by default; `--apply` installs it for the current
 * user only (Task Scheduler task, launchd agent, systemd user timer). */
import { join } from 'node:path';

export type Schedule = { os: 'windows' | 'macos' | 'linux'; files: { path: string; content: string }[]; commands: string[] };

export function schedule(os: NodeJS.Platform, home: string, teamkitCmd = 'teamkit'): Schedule {
  if (os === 'win32') {
    return {
      os: 'windows',
      files: [],
      commands: [`schtasks /Create /F /SC HOURLY /TN "TeamKit Update" /TR "cmd /c ${teamkitCmd} update --quiet"`],
    };
  }
  if (os === 'darwin') {
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>dev.teamkit.update</string>
  <key>ProgramArguments</key><array><string>/bin/sh</string><string>-lc</string><string>${teamkitCmd} update --quiet</string></array>
  <key>StartInterval</key><integer>3600</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardErrorPath</key><string>${home}/Library/Logs/teamkit-update.log</string>
</dict>
</plist>
`;
    const path = join(home, 'Library', 'LaunchAgents', 'dev.teamkit.update.plist');
    return { os: 'macos', files: [{ path, content: plist }], commands: [`launchctl bootstrap gui/$(id -u) "${path}"`] };
  }
  const unit = join(home, '.config', 'systemd', 'user');
  return {
    os: 'linux',
    files: [
      { path: join(unit, 'teamkit-update.service'), content: `[Unit]\nDescription=Team kit update\n\n[Service]\nType=oneshot\nExecStart=/bin/sh -lc '${teamkitCmd} update --quiet'\n` },
      { path: join(unit, 'teamkit-update.timer'), content: `[Unit]\nDescription=Team kit update, hourly\n\n[Timer]\nOnBootSec=5min\nOnUnitActiveSec=1h\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n` },
    ],
    commands: ['systemctl --user daemon-reload', 'systemctl --user enable --now teamkit-update.timer'],
  };
}
