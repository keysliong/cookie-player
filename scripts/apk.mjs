// Сборка APK: работает из любой оболочки (cmd, PowerShell, Git Bash)
import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'android');
const exe = path.join(dir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
const r = spawnSync(`"${exe}"`, ['assembleRelease'], { cwd: dir, stdio: 'inherit', shell: true });
process.exit(r.status ?? 1);
