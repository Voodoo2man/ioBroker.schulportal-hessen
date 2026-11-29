const path = require('path');
const { tests } = require('@iobroker/testing');

// Run integration tests - See https://github.com/ioBroker/testing for a detailed explanation and further options
tests.integration(path.join(__dirname, '..'), {
	// The moving dev tag now points to a prerelease without the setup script required by the harness.
	controllerVersion: '7.2.5',
});