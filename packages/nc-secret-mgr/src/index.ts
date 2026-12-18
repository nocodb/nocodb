import figlet from 'figlet';
import { Command } from 'commander';
import { getNocoConfig } from './core';
import { SecretManager } from './core';
import { NcError } from './core';
import { logger } from './core';

console.log(figlet.textSync('NocoDB Secret CLI'));

const program = new Command();

program
  .version('1.0.0')
  .description('NocoDB Secret CLI')
  .arguments('[prevSecret] [newSecret]')
  .option(
    '--nc-db <char>',
    'NocoDB  connection database url, equivalent to NC_DB env variable',
  )
  .option(
    '--nc-db-json <char>',
    'NocoDB connection database json, equivalent to NC_DB_JSON env variable',
  )
  .option(
    '--nc-db-json-file <char>',
    'NocoDB connection database json file path, equivalent to NC_DB_JSON_FILE env variable',
  )
  .option(
    '--database-url <char>',
    'JDBC database url, equivalent to DATABASE_URL env variable',
  )
  .option(
    '--database-url-file <char>',
    'JDBC database url file path, equivalent to DATABASE_URL_FILE env variable',
  )
  .option(
    '-p, --prev <char>',
    'old secret string to decrypt sources and integrations',
  )
  .option(
    '-n, --new <char>',
    'new secret string to encrypt sources and integrations',
  )
  .option(
    '--skip-unreadable',
    'leave secrets that cannot be decrypted as they are, instead of stopping',
  )
  .option(
    '--dry-run',
    'check every secret and report what would change, without writing anything',
  )
  .addHelpText(
    'after',
    '\nThe secrets can also be set with the NC_SECRET_MGR_PREV and NC_SECRET_MGR_NEW env variables, which keeps them out of the process list and shell history.',
  )
  .action(async (prevVal, newVal) => {
    let secretManager: SecretManager | undefined;

    try {
      const options = program.opts();
      const config = await getNocoConfig(options);
      const prevSecret =
        options.prev || prevVal || process.env.NC_SECRET_MGR_PREV;
      const newSecret = options.new || newVal || process.env.NC_SECRET_MGR_NEW;

      if (!prevSecret || !newSecret) {
        console.error('Error: Both prevSecret and newSecret are required.');
        program.help({ error: true });
      }

      secretManager = new SecretManager(prevSecret, newSecret, config);

      await secretManager.validateConfig();

      const { updates, unreadable, report, missing } =
        await secretManager.validateAndExtract();

      if (missing.length) {
        logger.warn(
          `These columns are not in the database, so nothing in them is rotated. Check that this tool is from the same NocoDB version as the database:\n${missing
            .map(({ table, column }) => `  ${table}.${column}`)
            .join('\n')}`,
        );
      }

      if (options.dryRun) {
        logger.info(
          `Dry run, nothing is written.\n${report
            .filter((r) => !r.missing)
            .map(
              (r) =>
                `  ${r.table}.${r.column}: ${r.toRotate} to re-encrypt, ${r.alreadyRotated} already on the new secret, ${r.unreadable} unreadable`,
            )
            .join('\n')}`,
        );
      }

      if (unreadable.length) {
        const rows = unreadable
          .map(({ table, column, id }) => `  ${table}.${column} (id ${id})`)
          .join('\n');
        const message = `${unreadable.length} secret(s) can't be decrypted with the old or the new secret:\n${rows}`;
        if (!options.skipUnreadable) {
          throw new NcError(
            `${message}\nNothing was updated. Fix or delete these rows, or pass --skip-unreadable to leave them as they are.`,
          );
        }
        logger.warn(message);
      }

      if (options.dryRun) {
        logger.success(`${updates.length} secret(s) would be re-encrypted`);
      } else {
        await secretManager.updateSecret(updates);
        logger.success(`Re-encrypted ${updates.length} secret(s)`);
      }
      await secretManager.close().catch(() => {});
      process.exit(0);
    } catch (e: any) {
      await secretManager?.close().catch(() => {});
      if (e instanceof NcError) {
        logger.error(e.message);
      } else {
        // Driver errors can carry bound values, the secrets among them.
        logger.error(
          `Unexpected ${e?.name || 'error'}${
            e?.code ? ` (${e.code})` : ''
          }. Nothing was updated.`,
        );
      }
      process.exit(1);
    }
  });

program.exitOverride((err) => {
  if (err.exitCode === 0) process.exit(0);
  if (err.code !== 'commander.help') console.error(err.message);
  process.exit(1);
});

program.parse(process.argv);
