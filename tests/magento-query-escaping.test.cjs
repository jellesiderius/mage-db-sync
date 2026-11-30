const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const MagentoConfigureTask = require('../dist/tasks/MagentoConfigureTask').default;

for (const isDdevActive of [true, false]) {
    test(`pass SQL literally through the shell (${isDdevActive ? 'DDEV' : 'local'})`, async (t) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mage-db-sync-query-'));
        const bin = path.join(root, 'bin');
        fs.mkdirSync(bin);
        const argsFile = path.join(root, 'args.json');
        const executable = [
            '#!/usr/bin/env node',
            "const fs = require('node:fs');",
            "const path = require('node:path');",
            "fs.writeFileSync(path.join(__dirname, '..', 'args.json'), JSON.stringify(process.argv.slice(2)));"
        ].join('\n');
        for (const command of ['ddev', 'magerun2']) {
            fs.writeFileSync(path.join(bin, command), executable, { mode: 0o755 });
        }

        const originalPath = process.env.PATH;
        process.env.PATH = [bin, path.dirname(process.execPath), originalPath].join(path.delimiter);
        t.after(() => {
            if (originalPath === undefined) delete process.env.PATH;
            else process.env.PATH = originalPath;
            fs.rmSync(root, { recursive: true, force: true });
        });

        const query = [
            'UPDATE xtento_orderexport_profile SET `enabled` = 1;',
            'UPDATE xtento_orderexport_profile SET `cronjob_enabled` = 0;',
            "SELECT 'O''Brien', '$HOME', '$(touch INJECTED)', '`touch BACKTICK_INJECTED`', 'C:\\tmp', '\"quoted\"';"
        ].join('\n');
        const config = {
            settings: {
                currentFolder: root,
                isDdevActive,
                magerun2CommandLocal: 'magerun2',
                runCommands: 'yes',
                databaseCommand: query
            }
        };
        let tasks;
        const list = { add: (group) => group.task({}, { newListr: (items) => { tasks = items; } }) };
        await new MagentoConfigureTask().configure(list, config);
        await tasks.find((task) => task.title === 'Running project commands').task();

        assert.deepEqual(JSON.parse(fs.readFileSync(argsFile, 'utf8')), isDdevActive
            ? ['mysql', '-e', query]
            : ['db:query', query]);
        for (const marker of ['INJECTED', 'BACKTICK_INJECTED']) {
            assert.equal(fs.existsSync(path.join(root, marker)), false);
        }
    });
}
