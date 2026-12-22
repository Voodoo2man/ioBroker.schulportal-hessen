const { expect } = require('chai');
const { createHash } = require('crypto');
const Module = require('module');
const { getPortalDateWindow } = require('../build/lib/portal-dates');

const originalLoad = Module._load;
Module._load = function (request, ...args) {
	if (request === '@iobroker/adapter-core') {
		return {
			Adapter: class {
				on() {}
			},
		};
	}
	return originalLoad.call(this, request, ...args);
};
let SchulportalHessenAdapter;
try {
	({ SchulportalHessenAdapter } = require('../build/lib/adapter'));
} finally {
	Module._load = originalLoad;
}

function makeAdapter() {
	const adapter = new SchulportalHessenAdapter();
	adapter.namespace = 'schulportal-hessen.0';
	adapter.log = { debug: () => undefined, warn: () => undefined, error: () => undefined };
	const objects = new Map();
	const states = new Map();

	adapter.getObjectAsync = async id => {
		const object = objects.get(id);
		return object ? { ...object, _id: `${adapter.namespace}.${id}` } : null;
	};
	adapter.setObjectNotExistsAsync = async (id, object) => {
		if (!objects.has(id)) {
			objects.set(id, { _id: id, ...object });
		}
	};
	adapter.extendObjectAsync = async (id, partial) => {
		const existing = objects.get(id);
		if (!existing) {
			throw new Error(`Missing object ${id}`);
		}
		objects.set(id, {
			...existing,
			...partial,
			common: { ...existing.common, ...partial.common },
			native: { ...existing.native, ...partial.native },
		});
	};
	adapter.getStateAsync = async id => states.get(id) ?? null;
	adapter.setStateAsync = async (id, state) => {
		states.set(id, { ...states.get(id), ...state });
	};
	adapter.getObjectListAsync = async params => {
		const startkey = params?.startkey ?? '';
		const endkey = params?.endkey ?? '\uffff';
		const rows = [...objects].flatMap(([id, object]) => {
			const fullId = `${adapter.namespace}.${id}`;
			return fullId >= startkey && fullId <= endkey ? [{ id: fullId, value: { ...object, _id: fullId } }] : [];
		});
		return { rows };
	};
	adapter.setObjectAsync = async (id, object) => {
		objects.set(id, { _id: id, ...object });
	};
	adapter.delObjectAsync = async (id, options) => {
		for (const key of new Set([...objects.keys(), ...states.keys()])) {
			if (key === id || (options?.recursive && key.startsWith(`${id}.`))) {
				objects.delete(key);
				states.delete(key);
			}
		}
	};

	return { adapter, objects, states };
}

function jsonRecord(id, date, subject) {
	return {
		format: 'json',
		id: `json:${id}`,
		fields: { portalDate: date, columns: [{ header: 'Fach', value: subject }] },
	};
}

describe('built substitution runtime', () => {
	it('keeps readable paths and custom names attached to records across day rollover', async () => {
		const { adapter, objects, states } = makeAdapter();
		const records = [
			jsonRecord('built-row-12', '12.11.2026', 'Math'),
			jsonRecord('built-row-13', '13.11.2026', 'Music'),
		];
		const before = getPortalDateWindow(new Date('2026-11-10T12:00:00Z'));
		const forNov12 = getPortalDateWindow(new Date('2026-11-11T23:30:00Z'));
		const forNov13 = getPortalDateWindow(new Date('2026-11-12T23:30:00Z'));
		const commit = (window, rows = records) =>
			adapter.commitCompleteResource('substitutions', rows, 'substitutions', window);

		await commit(before);
		await adapter.extendObjectAsync('substitutions.2026-11-12.portal-record', {
			common: { name: { en: 'Math slot', de: 'Mathe' } },
		});
		await adapter.extendObjectAsync('substitutions.2026-11-13.portal-record', {
			common: { name: 'Music slot' },
		});
		await adapter.extendObjectAsync('substitutions.2026-11-12.portal-record.subject', {
			common: { name: 'Math subject', custom: { 'test.0': { enabled: true } } },
		});
		await adapter.extendObjectAsync('substitutions.2026-11-13.portal-record.subject', {
			common: { name: 'Music subject', custom: { 'test.0': { enabled: false } } },
		});
		// Simulate retained adapter-generated legacy objects, including their original ownership metadata.
		const oldMathRecord = objects.get('substitutions.2026-11-12.portal-record');
		const oldMathSubject = objects.get('substitutions.2026-11-12.portal-record.subject');
		await commit(forNov12);

		const row12SourceId = createHash('sha256').update(records[0].id).digest('hex');
		const staleRecordId = 'substitutions.2026-11-12.portal-record';
		const staleRecord = objects.get(staleRecordId);
		objects.set(staleRecordId, {
			...(staleRecord ?? oldMathRecord),
			_id: staleRecordId,
			common: { ...staleRecord?.common, name: 'Old Math slot' },
		});
		const staleSubjectId = `${staleRecordId}.subject`;
		const staleSubject = objects.get(staleSubjectId);
		objects.set(staleSubjectId, {
			...(staleSubject ?? oldMathSubject),
			_id: staleSubjectId,
			common: { ...staleSubject?.common, name: 'Old Math subject', custom: { 'test.0': { enabled: true } } },
		});
		const staleRecordPaths = JSON.parse(states.get('substitutions.recordPaths').val);
		staleRecordPaths[row12SourceId] = ['2026-11-12.portal-record', 'today.portal-record'];
		states.set('substitutions.recordPaths', { val: JSON.stringify(staleRecordPaths), ack: true });
		await adapter.extendObjectAsync('substitutions.today.portal-record', {
			common: { name: 'Latest Math slot' },
		});
		await adapter.extendObjectAsync('substitutions.today.portal-record.subject', {
			common: { name: 'Latest Math subject', custom: { 'test.0': { enabled: false } } },
		});
		await commit(forNov12);
		expect(objects.get('substitutions.today.portal-record')?.common.name).to.equal('Latest Math slot');
		expect(objects.get('substitutions.today.portal-record.subject')?.common.name).to.equal('Latest Math subject');
		expect(objects.get('substitutions.today.portal-record.subject')?.common.custom).to.deep.equal({
			'test.0': { enabled: false },
		});

		const originalExtendObjectAsync = adapter.extendObjectAsync;
		let simulatedFailure = false;
		adapter.extendObjectAsync = async (id, partial) => {
			if (id === 'substitutions.2026-11-12.portal-record' && !simulatedFailure) {
				simulatedFailure = true;
				throw new Error('Simulated rollover write failure');
			}
			return originalExtendObjectAsync(id, partial);
		};
		try {
			await commit(forNov13, [...records].reverse());
			throw new Error('Expected the simulated write failure');
		} catch (error) {
			expect(error.message).to.equal('Simulated rollover write failure');
		} finally {
			adapter.extendObjectAsync = originalExtendObjectAsync;
		}
		await commit(forNov13, [...records].reverse());

		expect(states.get('substitutions.pendingRecordFieldMetadata')?.val).to.equal('{}');
		expect(objects.get('substitutions.today.portal-record')?.common.name).to.equal('Music slot');
		expect(objects.get('substitutions.today.portal-record.subject')?.common.name).to.equal('Music subject');
		expect(objects.get('substitutions.today.portal-record.subject')?.common.custom).to.deep.equal({
			'test.0': { enabled: false },
		});
		expect(objects.get('substitutions.2026-11-12.portal-record.subject')?.common.name).to.equal(
			'Latest Math subject',
		);
		expect(objects.get('substitutions.2026-11-12.portal-record.subject')?.common.custom).to.deep.equal({
			'test.0': { enabled: false },
		});
		expect(objects.get('substitutions.2026-11-12.portal-record')?.common.name).to.equal('Latest Math slot');
		const recordPaths = JSON.parse(states.get('substitutions.recordPaths').val);
		const todayPath = recordPaths[createHash('sha256').update(records[1].id).digest('hex')];
		expect(Array.isArray(todayPath) ? todayPath[0] : todayPath).to.equal('today.portal-record');
	});

	it('keeps newer target customizations when a retry follows a late refresh failure', async () => {
		const { adapter, objects, states } = makeAdapter();
		const records = [
			jsonRecord('late-row-12', '12.11.2026', 'Math'),
			jsonRecord('late-row-13', '13.11.2026', 'Music'),
		];
		const before = getPortalDateWindow(new Date('2026-11-10T12:00:00Z'));
		const forNov12 = getPortalDateWindow(new Date('2026-11-11T23:30:00Z'));
		const forNov13 = getPortalDateWindow(new Date('2026-11-12T23:30:00Z'));
		const commit = (window, rows = records) =>
			adapter.commitCompleteResource('substitutions', rows, 'substitutions', window);

		await commit(before);
		await adapter.extendObjectAsync('substitutions.2026-11-13.portal-record', {
			common: { name: 'Original Music slot' },
		});
		await adapter.extendObjectAsync('substitutions.2026-11-13.portal-record.subject', {
			common: { name: 'Original Music subject', custom: { 'test.0': { enabled: false } } },
		});
		await commit(forNov12);

		const originalSetStateAsync = adapter.setStateAsync;
		adapter.setStateAsync = async (id, state) => {
			if (id === 'substitutions.dailyJsonDates') {
				throw new Error('Simulated late refresh failure');
			}
			return originalSetStateAsync(id, state);
		};
		try {
			await commit(forNov13, [...records].reverse());
			throw new Error('Expected the simulated late refresh failure');
		} catch (error) {
			expect(error.message).to.equal('Simulated late refresh failure');
		} finally {
			adapter.setStateAsync = originalSetStateAsync;
		}

		const pending = JSON.parse(states.get('substitutions.pendingRecordFieldMetadata').val);
		const row13SourceId = createHash('sha256').update(records[1].id).digest('hex');
		expect(pending[row13SourceId].appliedPath).to.equal('today.portal-record');
		await adapter.extendObjectAsync('substitutions.today.portal-record', {
			common: { name: 'User updated Music slot' },
		});
		await adapter.extendObjectAsync('substitutions.today.portal-record.subject', {
			common: { name: 'User updated Music subject', custom: { 'test.0': { enabled: 'new' } } },
		});
		await commit(forNov13, [...records].reverse());

		expect(states.get('substitutions.pendingRecordFieldMetadata')?.val).to.equal('{}');
		expect(objects.get('substitutions.today.portal-record')?.common.name).to.equal('User updated Music slot');
		expect(objects.get('substitutions.today.portal-record.subject')?.common.name).to.equal(
			'User updated Music subject',
		);
		expect(objects.get('substitutions.today.portal-record.subject')?.common.custom).to.deep.equal({
			'test.0': { enabled: 'new' },
		});
	});
});
