const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const consoleUtils = require('../dist/utils/Console');
const { ServiceContainer } = require('../dist/core/ServiceContainer');
const DownloadTask = require('../dist/tasks/DownloadTask').default;
const ConfigurationQuestions = require('../dist/questions/ConfigurationQuestions').default;

const PRESET = 'full, strip project tables';

async function dumpCommand(t, { strip, projectConfig = null, importDatabase = 'yes' }) {
    t.mock.method(consoleUtils, 'sshMagentoRootFolderMagerunCommand', (command) => command);

    const downloader = new DownloadTask();
    downloader.services = {
        getLogger: () => ({ info() {}, warn() {}, debug() {}, error() {} }),
        getConfig: () => ({
            getProjectConfig: () => projectConfig,
            getStaticSettings: () => ({ settings: { databaseStripDevelopment: { default: ['@development'], custom: [] } } })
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
        settings: { syncTypes: ['Magento database'], strip, import: importDatabase },
        databases: { databaseKey: 'shop', databaseType: 'production', databaseData: { username: 'user', server: 'example.test' } },
        serverVariables: { databaseName: 'shop' },
        customConfig: {}
    };

    await downloader.addTasks({ add() {} }, config, ssh, null);
    const dumpTask = downloader.downloadTasks.find((task) => task.title.startsWith('Dumping Magento database'));
    await dumpTask.task({}, {});

    return commands.find((command) => command.includes('db:dump'));
}

async function stripChoices(t, projectConfig) {
    t.mock.method(ServiceContainer, 'getInstance', () => ({
        getConfig: () => ({ getProjectConfig: () => projectConfig })
    }));

    const questions = new ConfigurationQuestions();
    await questions.addQuestions({ settings: { syncTypes: ['Magento database'] }, databases: { databaseData: {} } });

    return questions.questionsOne.find((question) => question.name === 'strip').choices;
}

test('full dump strips the databaseStripFull tables', async (t) => {
    const command = await dumpCommand(t, { strip: PRESET, projectConfig: { databaseStripFull: 'custom_log custom_queue_*' } });

    assert.ok(command.includes("--strip='custom_log custom_queue_*'"), command);
    assert.doesNotMatch(command, /--human-readable/);
});

test('databaseStripFull accepts default and custom lists', async (t) => {
    const command = await dumpCommand(t, {
        strip: PRESET,
        projectConfig: { databaseStripFull: { default: ['custom_log'], custom: ['custom_queue_*'] } }
    });

    assert.ok(command.includes("--strip='custom_log custom_queue_*'"), command);
});

test('databaseStripFull also applies to download-only runs', async (t) => {
    const command = await dumpCommand(t, { strip: PRESET, importDatabase: 'no', projectConfig: { databaseStripFull: 'custom_log' } });

    assert.ok(command.includes("--strip='custom_log'"), command);
});

test('databaseStripFull is shell-escaped', async (t) => {
    const command = await dumpCommand(t, { strip: PRESET, projectConfig: { databaseStripFull: `custom_log" $(touch INJECTED) 'x` } });

    assert.ok(command.includes(`--strip='custom_log" $(touch INJECTED) '\\''x'`), command);
});

test('full preset still dumps all tables', async (t) => {
    const command = await dumpCommand(t, { strip: 'full', projectConfig: { databaseStripFull: 'custom_log' } });

    assert.doesNotMatch(command, /--strip/);
});

test('project strip preset is offered only when databaseStripFull is set', async (t) => {
    assert.ok((await stripChoices(t, { databaseStripFull: 'custom_log' })).includes(PRESET));
    assert.ok(!(await stripChoices(t, { databaseStripDevelopment: 'custom_log' })).includes(PRESET));
    assert.ok(!(await stripChoices(t, null)).includes(PRESET));
});

test('project strip preset is hidden when databaseStripFull contains no table names', async (t) => {
    for (const databaseStripFull of ['', ' \t\n ', { default: [], custom: [] }, { default: [' '], custom: [''] }, {}]) {
        assert.ok(!(await stripChoices(t, { databaseStripFull })).includes(PRESET), JSON.stringify(databaseStripFull));
    }
    assert.ok((await stripChoices(t, { databaseStripFull: { default: [], custom: ['custom_log_*'] } })).includes(PRESET));
});

test('keep customer data preset does not strip customer groups', () => {
    const staticSettingsPath = path.join(__dirname, '..', 'config', 'static-settings.json');
    const staticSettings = JSON.parse(fs.readFileSync(staticSettingsPath, 'utf8'));
    const keepCustomerData = staticSettings.settings.databaseStripKeepCustomerData;
    const allTables = [...keepCustomerData.default, ...keepCustomerData.custom];

    for (const group of ['@customers', '@trade', '@development']) {
        assert.ok(!allTables.includes(group), `databaseStripKeepCustomerData must not include ${group}`);
    }
});
