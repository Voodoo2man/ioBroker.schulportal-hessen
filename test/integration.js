const path = require('path');
const assert = require('node:assert/strict');
const { tests } = require('@iobroker/testing');

// Run integration tests - See https://github.com/ioBroker/testing for a detailed explanation and further options
tests.integration(path.join(__dirname, '..'), {
	// The moving dev tag now points to a prerelease without the setup script required by the harness.
	controllerVersion: '7.2.5',
	defineAdditionalTests({ suite, it }) {
		suite('Admin Health with no configured account', getHarness => {
			it('answers getHealth on the real controller without any portal requests', async function () {
				this.timeout(20_000);
				const harness = getHarness();
				await harness.changeAdapterConfig('schulportal-hessen', { native: { schoolId: '', credentialId: '' } });
				await harness.startAdapterAndWait();
				const result = await new Promise((resolve, reject) => {
					const timeout = setTimeout(() => reject(new Error('Admin Health request timed out')), 5_000);
					harness.sendTo('schulportal-hessen.0', 'getHealth', {}, response => {
						clearTimeout(timeout);
						resolve(response);
					});
				});
				assert.deepEqual(result, { findings: [] });
			});
		});
	},
});
