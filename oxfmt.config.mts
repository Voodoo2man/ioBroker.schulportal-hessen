import config from '@iobroker/ox-config/oxfmt.config.mjs';

export default {
	...config,
	useTabs: true,
	ignorePatterns: [
		...config.ignorePatterns,
		'.dev-server/',
		'.vscode/',
		'*.test.js',
		'test/**/*.js',
		'build/',
		'dist/',
		'admin/words.js',
		'admin/admin.d.ts',
		'admin/blockly.js',
		'**/adapter-config.d.ts',
		'widgets/**/*.js',
	],
};
