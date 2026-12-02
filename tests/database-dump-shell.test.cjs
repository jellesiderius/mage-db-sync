const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { gunzipSync } = require('node:zlib');
const { test } = require('node:test');
const DownloadTask = require('../dist/tasks/DownloadTask').default;

const execFileAsync = promisify(execFile);
const FULL_PROJECT = 'full, strip project tables';
const PAYLOAD = ['custom_log_* $MAGE_DB_SYNC_STRIP_SECRET $(touch INJECTED) `touch BACKTICK_INJECTED` "quoted" \'single\'', 'other_table'].join('\n');
const developmentProject = { databaseStripDevelopment: PAYLOAD };
const fullProject = { databaseStripFull: PAYLOAD };
const cases = [
    { name: 'project full/string', strip: FULL_PROJECT, projectConfig: fullProject, expected: PAYLOAD },
    { name: 'project full/object/download only', strip: FULL_PROJECT, import: 'no', projectConfig: { databaseStripFull: { default: ['@log'], custom: [PAYLOAD] } }, expected: '@log ' + PAYLOAD },
    { name: 'stripped/project', strip: 'stripped', projectConfig: developmentProject, expected: '@development ' + PAYLOAD },
    { name: 'keep customers/project', strip: 'keep customer data', projectConfig: developmentProject, expected: '@customers ' + PAYLOAD },
    { name: 'stripped/static settings', strip: 'stripped', staticCustom: [PAYLOAD], expected: '@development ' + PAYLOAD },
    { name: 'stripped/download only', strip: 'stripped', import: 'no', projectConfig: developmentProject, expected: '@development' },
    { name: 'keep customers/download only', strip: 'keep customer data', import: 'no', projectConfig: developmentProject, expected: '@customers' },
    { name: 'custom selection', strip: 'custom', stripOptions: ['customers', 'admin', 'sales', 'quotes', 'search', 'dotmailer', 'config'], expected: '@log @sessions @temp @aggregated @replica @newrelic_reporting' },
    { name: 'full', strip: 'full', projectConfig: fullProject },
    { name: 'human readable', strip: 'full and human readable', projectConfig: fullProject, humanReadable: true }
];

for (const gzip of [false, true]) {
    for (const scenario of cases) {
        test('remote shell preserves dump arguments (' + scenario.name + ', ' + (gzip ? 'gzip' : 'SQL') + ')', async (t) => {
            const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mage-db-sync-dump-shell-'));
            t.after(() => fs.rmSync(root, { recursive: true, force: true }));
            const project = path.join(root, "project 'quotes' $(touch FOLDER_INJECTED)");
            const bin = path.join(root, 'bin');
            const dumps = path.join(root, 'dumps');
            for (const directory of [project, bin, dumps]) fs.mkdirSync(directory);
            fs.writeFileSync(path.join(project, 'custom_log_expanded'), 'wildcard must stay literal');
            fs.writeFileSync(path.join(bin, 'magerun2'), [
                '#!/usr/bin/env node',
                "const fs = require('node:fs');",
                "const path = require('node:path');",
                "fs.writeFileSync(path.join(__dirname, '..', 'args.json'), JSON.stringify(process.argv.slice(2)));",
                "process.stdout.write('SELECT 1;');"
            ].join('\n'), { mode: 0o755 });
            // Keep the command's move to '~' entirely inside this temporary fixture.
            fs.writeFileSync(path.join(bin, 'mv'), [
                '#!/usr/bin/env node',
                "const fs = require('node:fs');",
                "const path = require('node:path');",
                "fs.renameSync(process.argv[2], path.join(__dirname, '..', 'dumps', path.basename(process.argv[2])));"
            ].join('\n'), { mode: 0o755 });

            const environment = {
                ...process.env,
                PATH: [bin, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
                MAGE_DB_SYNC_STRIP_SECRET: 'must-not-expand'
            };
            const ssh = {
                execCommand: async (command) => {
                    if (command === 'which gzip') return { code: gzip ? 0 : 1, stdout: '', stderr: '' };
                    if (!command.includes('db:dump')) return { code: 0, stdout: '0', stderr: '' };
                    const result = await execFileAsync('/bin/sh', ['-c', command], { cwd: project, env: environment });
                    return { code: 0, ...result };
                }
            };
            const downloader = new DownloadTask();
            downloader.services = {
                getLogger: () => ({ info() {}, warn() {}, debug() {}, error() {} }),
                getConfig: () => ({
                    getProjectConfig: () => scenario.projectConfig,
                    getStaticSettings: () => ({ settings: {
                        databaseStripDevelopment: { default: ['@development'], custom: scenario.staticCustom || [] },
                        databaseStripKeepCustomerData: { default: ['@customers'], custom: [] }
                    } })
                })
            };
            const config = {
                settings: { syncTypes: ['Magento database'], strip: scenario.strip, import: scenario.import || 'yes', stripOptions: scenario.stripOptions },
                databases: {
                    databaseKey: "shop 'quote' $(touch FILE_INJECTED)",
                    databaseType: 'production',
                    databaseData: { username: 'test', server: 'example.test', externalProjectFolder: project }
                },
                serverVariables: { databaseName: 'shop', externalPhpPath: '', magerunFile: 'magerun2' },
                customConfig: {}
            };

            await downloader.addTasks({ add() {} }, config, ssh, null);
            const dumpTask = downloader.downloadTasks.find((task) => task.title.startsWith('Dumping Magento database'));
            await dumpTask.task({}, {});

            const args = JSON.parse(fs.readFileSync(path.join(root, 'args.json'), 'utf8'));
            assert.equal(args[0], 'db:dump');
            assert.deepEqual(args.filter((arg) => arg.startsWith('--strip=')), scenario.expected ? ['--strip=' + scenario.expected] : []);
            assert.equal(args.includes('--human-readable'), Boolean(scenario.humanReadable));
            const dump = fs.readFileSync(path.join(dumps, config.databaseFileName));
            assert.equal((gzip ? gunzipSync(dump) : dump).toString(), 'SELECT 1;');
            for (const marker of ['INJECTED', 'BACKTICK_INJECTED', 'FILE_INJECTED', 'FOLDER_INJECTED']) {
                assert.equal(fs.existsSync(path.join(project, marker)), false, marker + ' must not be executed');
            }
        });
    }
}
