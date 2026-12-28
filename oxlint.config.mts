import config from '@iobroker/ox-config';

export default {
	...config,
	ignorePatterns: [
		'.dev-server/',
		'.vscode/',
		'*.test.js',
		'test/**/*.js',
		'*.config.mts',
		'build/',
		'dist/',
		'admin/words.js',
		'admin/admin.d.ts',
		'admin/blockly.js',
		'**/adapter-config.d.ts',
		'widgets/**/*.js',
	],
};
