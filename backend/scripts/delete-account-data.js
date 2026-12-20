// #498: deletes the data of one account when the person asks for it (Ley 1581
// de 2012), with services/accountDeletion.js. See docs/deployment.md,
// "Personal data requests".
//
//   node scripts/delete-account-data.js <email or id>            what would change
//   node scripts/delete-account-data.js <email or id> --confirm  deletes it
//
// DATABASE_URL says which database. Without --confirm nothing is saved.
async function main() {
    const args = process.argv.slice(2);
    const apply = args.includes('--confirm');
    const who = args.filter((arg) => arg !== '--confirm');
    if (who.length !== 1 || who[0].startsWith('--')) {
        console.error('Usage: node scripts/delete-account-data.js <email or id> [--confirm]');
        return 2;
    }
    if (!process.env.DATABASE_URL) {
        console.error('DATABASE_URL is missing');
        return 2;
    }
    const { deleteAccountData, AccountDeletionRefused } = require('../src/services/accountDeletion');
    const { sequelize } = require('../src/models');
    const target = who[0].includes('@') ? { email: who[0] } : { id: who[0] };
    try {
        const result = await deleteAccountData(target, { apply });
        if (result.alreadyDeleted) {
            console.log(`The data of the account ${result.id} was already deleted: nothing changed`);
            return 0;
        }
        console.log(JSON.stringify(result, null, 2));
        console.log(apply
            ? `Done: the data of the account ${result.id} was deleted`
            : 'Nothing was saved. Run it again with --confirm to delete it');
        return 0;
    } catch (error) {
        if (error instanceof AccountDeletionRefused) {
            console.error(`Refused (${error.code}): ${error.message}. Nothing changed`);
            return 1;
        }
        console.error(`Nothing changed: ${error.message}. If it says "Deadlock", run it again`);
        return 1;
    } finally {
        await sequelize.close();
    }
}

main().then((code) => { process.exitCode = code; });
