// npm start
import { addressesFrom, createApp } from './server.ts';
import { openDatabase } from './database.ts';
import { clockFrom, dayOf, minuteOf, timeOf } from './time.ts';

function stop(message: string): never { console.error(message); process.exit(1); }

const port = Number(process.env.PORT || 8500);
if (!Number.isInteger(port) || port < 1024 || port > 65535) stop('PORT must be a number such as 8500.');
try {
  const addresses = addressesFrom(process.env.EXTRA_ADDRESSES, port), clock = clockFrom(process.env), db = openDatabase(), server = createApp({ db, clock, port, addresses });
  server.on('error', error => stop((error as NodeJS.ErrnoException).code === 'EADDRINUSE' ? `Port ${port} is taken by another program. Choose another one:  PORT=8501 npm start` : 'The app could not start.'));
  server.listen(port, '127.0.0.1', () => {                 // this Mac only
    console.log(`The Restaurant is open at http://localhost:${port}  (the host: http://localhost:${port}/host)`);
    console.log(`It accepts these addresses and no others: ${[...new Set(addresses.values())].join(', ')}`);
    if (clock.pretend) { const now = minuteOf(clock.ms()); console.log(`PRACTICE: the app pretends that it's ${dayOf(now)}, ${timeOf(now)}.`); }
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { server.close(); server.closeAllConnections(); db.close(); process.exit(0); });
} catch (error) {
  stop(error instanceof Error ? error.message : 'The app could not start.');
}
