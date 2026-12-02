import { error } from "console";
import inquirer from 'inquirer'
import { ServiceContainer } from '../core/ServiceContainer';

class ConfigurationQuestions {
    private questionsOne: any[] = [];
    private questionsTwo: any[] = [];
    private questionsThree: any[] = [];

    configure = async (config: any) => {
        await this.addQuestions(config);

        // Set import configs
        await inquirer
            .prompt(this.questionsOne)
            .then((answers) => {
                // Set stripped setting
                config.settings.stripMode = answers.stripMode;
                
                if (answers.stripMode === 'preset') {
                    config.settings.strip = answers.strip;
                } else if (answers.stripMode === 'custom') {
                    // Build custom strip configuration
                    config.settings.strip = 'custom';
                    config.settings.stripOptions = answers.stripOptions || [];
                }

                // Set import setting for Magento
                config.settings.import = answers.import;

                if (config.settings.rsyncInstalled) {
                    // Set image import setting for Shopware
                    config.settings.syncImages = answers.syncImages;
                }

                if (answers.runCommands && answers.runCommands == 'yes') {
                    config.settings.runCommands = 'yes';
                }

                // Set wordpress download value
                config.settings.wordpressDownload = answers.wordpressDownload;
                
                // Set wordpress uploads sync value (only asked if Images is checked)
                if (answers.wordpressUploadsSync) {
                    config.settings.wordpressUploadsSync = answers.wordpressUploadsSync;
                }

                // Change location of database download depending on answer
                if (config.settings.import == 'yes') {
                    config.customConfig.localDatabaseFolderLocation = config.settings.currentFolder;
                }
            })
            .catch((err: { message: any; }) => {
                error(`Something went wrong: ${err.message}`);
                throw err;
            });

        if (config.settings.wordpressDownload && config.settings.wordpressDownload == 'yes') {
            // Set import configs
            await inquirer
                .prompt(this.questionsTwo)
                .then((answers) => {
                    // Set import setting for Wordpress
                    config.settings.wordpressImport = answers.wordpressImport

                    // Change location of database download depending on answer
                    if (config.settings.wordpressImport == 'yes') {
                        config.customConfig.localDatabaseFolderLocation = config.settings.currentFolder;
                    }
                })
                .catch((err: { message: any; }) => {
                    error(`Something went wrong: ${err.message}`);
                    throw err;
                });
        }


        if (config.settings.syncImages == 'yes') {
            // Set import configs
            await inquirer
                .prompt(this.questionsThree)
                .then((answers) => {
                    config.settings.syncImageTypes = answers.syncImageTypes;
                })
                .catch((err: { message: any; }) => {
                    error(`Something went wrong: ${err.message}`);
                    throw err;
                });
        }
    }

    // Add questions
    addQuestions = async (config: any) => {
        if (config.settings.syncTypes.includes('Magento database')) {
            // Offer a full dump without the project tables only when the project config lists them
            const projectFullStrip = ServiceContainer.getInstance().getConfig().getProjectConfig()?.databaseStripFull;
            const hasProjectFullStrip = typeof projectFullStrip === 'string'
                ? projectFullStrip.trim().length > 0
                : [...(projectFullStrip?.default || []), ...(projectFullStrip?.custom || [])]
                    .some(table => table.trim().length > 0);

            this.questionsOne.push(
                {
                    type: 'select',
                    name: 'stripMode',
                    default: 'preset',
                    message: 'How do you want to configure database stripping?',
                    choices: [
                        { name: 'Use preset (recommended)', value: 'preset' },
                        { name: 'Custom selection', value: 'custom' }
                    ]
                },
                {
                    type: 'select',
                    name: 'strip',
                    default: 'stripped',
                    message: 'Select a preset configuration:',
                    choices: [
                        'stripped',
                        'keep customer data',
                        'full',
                        ...(hasProjectFullStrip ? ['full, strip project tables'] : []),
                        'full and human readable'
                    ],
                    when: (answers: any) => answers.stripMode === 'preset'
                },
                {
                    type: 'checkbox',
                    name: 'stripOptions',
                    message: 'Select data to KEEP in the database (uncheck to strip):',
                    choices: [
                        { name: 'Customer data (addresses, accounts, etc.)', value: 'customers', checked: false },
                        { name: 'Admin users', value: 'admin', checked: false },
                        { name: 'Sales data (orders, invoices, shipments)', value: 'sales', checked: false },
                        { name: 'Quotes/Cart data', value: 'quotes', checked: false },
                        { name: 'Search indexes', value: 'search', checked: false },
                        { name: 'Dotmailer/Email marketing data', value: 'dotmailer', checked: false },
                        { name: 'Configuration settings', value: 'config', checked: true }
                    ],
                    when: (answers: any) => answers.stripMode === 'custom'
                }
            );
        }

        // Only push questions if Magento project is found
        if (config.settings.currentFolderIsMagento && config.settings.syncTypes.includes('Magento database')) {
            this.questionsOne.push(
                {
                    type: 'select',
                    name: 'import',
                    default: 'yes',
                    message: 'Import Magento database?',
                    choices: ['yes', 'no']
                }
            );
        }

        if (config.settings.currentFolderIsMagento && config.settings.syncTypes.includes('Images')) {
            if (config.settings.rsyncInstalled) {
                this.questionsOne.push(
                    {
                        type: 'select',
                        name: 'syncImages',
                        default: 'no',
                        message: 'Synchronize Magento media images?',
                        choices: ['yes', 'no']
                    }
                );
            }
        }

        if (config.settings.magerun2Command && config.settings.magerun2Command.length > 0 || config.settings.databaseCommand && config.settings.databaseCommand.length > 0) {
            this.questionsOne.push(
                {
                    type: 'select',
                    name: 'runCommands',
                    default: 'yes',
                    message: 'Run project commands?',
                    choices: ['yes', 'no']
                }
            );
        }

        if (config.databases.databaseData.wordpress && config.settings.syncTypes.includes('Wordpress database')) {
            this.questionsOne.push(
                {
                    type: 'select',
                    name: 'wordpressDownload',
                    default: 'yes',
                    message: 'Download wordpress database?',
                    choices: ['yes', 'no']
                }
            );
            
            // WordPress uploads sync - only show if Images is also checked
            if (config.settings.syncTypes.includes('Images') && config.settings.rsyncInstalled) {
                this.questionsOne.push(
                    {
                        type: 'select',
                        name: 'wordpressUploadsSync',
                        default: 'yes',
                        message: 'Sync WordPress uploads (wp/wp-content/uploads)?',
                        choices: ['yes', 'no']
                    }
                );
            }

            if (config.settings.currentFolderhasWordpress) {
                this.questionsTwo.push(
                    {
                        type: 'select',
                        name: 'wordpressImport',
                        default: 'yes',
                        message: 'Import and configure WordPress database?',
                        choices: ['yes', 'no']
                    }
                );
            }
        }

        if (config.settings.syncTypes.includes('Images')) {
            this.questionsThree.push(
                {
                    type: 'checkbox',
                    name: 'syncImageTypes',
                    message: 'Synchronize Magento media image folders',
                    choices: ['Category images', 'Product images', 'WYSIWYG images', 'Everything else'],
                    default: ['Category images', 'Product images', 'WYSIWYG images']
                }
            );
        }
    }
}

export default ConfigurationQuestions
