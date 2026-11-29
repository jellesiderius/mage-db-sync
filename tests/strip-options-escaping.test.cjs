const assert = require('node:assert/strict');
const { test } = require('node:test');
const consoleUtils = require('../dist/utils/Console');
const DownloadTask = require('../dist/tasks/DownloadTask').default;

const UNSAFE_TABLES = `custom_log_* custom_queue" $(touch INJECTED) 'x`;
const ESCAPED_TABLES = `custom_log_* custom_queue" $(touch INJECTED) '\\''x`;

async function dumpCommand(t, settings, projectConfig = null) {
    t.mock.method(consoleUtils, 'sshMagentoRootFolderMagerunCommand', (command) => command);

    const downloader = new DownloadTask();
    downloader.services = {
        getLogger: () => ({ info() {}, warn() {}, debug() {}, error() {} }),
        getConfig: () => ({
            getProjectConfig: () => projectConfig,
            getStaticSettings: () => ({
                settings: {
                    databaseStripDevelopment: { default: ['@development'], custom: [] },
                    databaseStripKeepCustomerData: { default: ['@customers'], custom: [] }
                }
            })
        })
    };

    const commands = [];
    const ssh = {
        execCommand: async (command) => {
            commands.push(command);
            return { code: 0, stdout: '', stderr: '' };
        }
    };
    const config = {
        settings: { syncTypes: ['Magento database'], import: 'yes', ...settings },
        databases: { databaseKey: 'shop', databaseType: 'production', databaseData: { username: 'user', server: 'example.test' } },
        serverVariables: { databaseName: 'shop' },
        customConfig: {}
    };

    await downloader.addTasks({ add() {} }, config, ssh, null);
    const dumpTask = downloader.downloadTasks.find((task) => task.title.startsWith('Dumping Magento database'));
    await dumpTask.task({}, {});

    return commands.find((command) => command.includes('db:dump'));
}

test('stripped preset shell-escapes project strip tables', async (t) => {
    const command = await dumpCommand(t, { strip: 'stripped' }, { databaseStripDevelopment: UNSAFE_TABLES });

    assert.ok(command.includes(`--strip='@development ${ESCAPED_TABLES}'`), command);
});

test('keep customer data preset shell-escapes project strip tables', async (t) => {
    const command = await dumpCommand(t, { strip: 'keep customer data' }, { databaseStripDevelopment: UNSAFE_TABLES });

    assert.ok(command.includes(`--strip='@customers ${ESCAPED_TABLES}'`), command);
});

test('custom selection passes strip groups as one quoted argument', async (t) => {
    const command = await dumpCommand(t, { strip: 'custom', stripOptions: [] });

    assert.ok(command.includes("--strip='@log @sessions @temp"), command);
});
