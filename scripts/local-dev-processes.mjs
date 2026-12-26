import { spawn } from 'node:child_process';

const services = [];
let stopping = false;

function stop(exitCode) {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  for (const service of services) signalGroup(service, 'SIGTERM');

  // Bound shutdown even if a watcher or one of its children gets stuck.
  const deadline = Date.now() + 11_000;
  const check = setInterval(() => {
    const running = services.filter((service) => signalGroup(service, 0));
    if (running.length && Date.now() < deadline) return;
    clearInterval(check);
    for (const service of running) signalGroup(service, 'SIGKILL');
  }, 100);
}

function signalGroup(service, signal) {
  if (!service.pid) return false;
  try {
    process.kill(-service.pid, signal);
    return true;
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
    return false;
  }
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

for (const name of ['api', 'worker', 'web']) {
  const service = spawn('sh', ['scripts/local-dev.sh', name], {
    detached: true,
    stdio: 'inherit',
  });
  services.push(service);
  service.on('error', (error) => {
    console.error(`Could not start local ${name}: ${error.message}`);
    stop(1);
  });
  service.on('exit', (code, signal) => {
    if (stopping) return;
    console.error(
      `Local ${name} exited (${signal ?? code}). Stopping local app processes.`,
    );
    stop(1);
  });
}
