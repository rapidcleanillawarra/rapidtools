import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EquipmentRow, SheetLineRow, SheetRow as DbSheetRow } from '../services/types';
import type { Schedule } from '../stores';
import type { SheetHeader, SheetRow } from './types';

type RecordedOp = {
	table: string;
	action: 'select' | 'insert' | 'upsert' | 'update' | 'delete';
	payload?: unknown;
	filters: Record<string, unknown>;
};

type QueryResult = { data?: unknown; error: { message: string } | null };
type MockHandler = (op: RecordedOp) => QueryResult;

const { recordedOps, setHandler } = vi.hoisted(() => {
	const ops: RecordedOp[] = [];
	let currentHandler: MockHandler = () => ({ data: [], error: null });

	return {
		recordedOps: ops,
		setHandler: (handler: MockHandler) => {
			currentHandler = handler;
		},
		runHandler: (op: RecordedOp) => currentHandler(op)
	};
});

vi.mock('$lib/supabase', () => {
	const makeBuilder = (table: string) => {
		const op: RecordedOp = { table, action: 'select', filters: {} };

		const builder: Record<string, unknown> = {
			select: () => builder,
			insert: (payload: unknown) => {
				op.action = 'insert';
				op.payload = payload;
				return builder;
			},
			upsert: (payload: unknown) => {
				op.action = 'upsert';
				op.payload = payload;
				return builder;
			},
			update: (payload: unknown) => {
				op.action = 'update';
				op.payload = payload;
				return builder;
			},
			delete: () => {
				op.action = 'delete';
				return builder;
			},
			eq: (col: string, val: unknown) => {
				op.filters[col] = val;
				return builder;
			},
			in: (col: string, val: unknown) => {
				op.filters[col] = val;
				return builder;
			},
			order: () => builder,
			limit: () => builder,
			gte: () => builder,
			lt: () => builder,
			single: () => {
				recordedOps.push(op);
				return Promise.resolve(runMock(op));
			},
			maybeSingle: () => {
				recordedOps.push(op);
				return Promise.resolve(runMock(op));
			},
			then: (
				onFulfilled?: (value: QueryResult) => unknown,
				onRejected?: (reason: unknown) => unknown
			) => {
				recordedOps.push(op);
				return Promise.resolve(runMock(op)).then(onFulfilled, onRejected);
			}
		};

		return builder;
	};

	let runMock: MockHandler = () => ({ data: [], error: null });

	// Re-export setter hook through vi.mock factory closure isn't needed; wire via globalThis
	(globalThis as Record<string, unknown>).__setSupabaseMockHandler = (fn: MockHandler) => {
		runMock = fn;
	};

	return {
		supabase: {
			from: (table: string) => makeBuilder(table)
		}
	};
});

import { bulkDeleteEquipments } from '../services/equipments';
import { saveSheet } from '../services/sheets';
import {
	deletedEquipmentLineToSheetRow,
	loadSheetRowsForCompany,
	persistSheet
} from './persistence';

function installMock(handler: MockHandler) {
	(globalThis as Record<string, (fn: MockHandler) => void>).__setSupabaseMockHandler(handler);
	void setHandler;
}

const SAMPLE_COMPANY: Schedule = {
	id: 'comp-1',
	company: 'Acme Cleaning',
	start_month: 1,
	occurence: 12,
	color: '#3b82f6',
	information: [],
	notes: []
};

describe('deleted equipment sheet persistence', () => {
	beforeEach(() => {
		recordedOps.length = 0;
	});

	it('converts a deleted-equipment sheet line from its equipment_info snapshot', () => {
		const line: SheetLineRow = {
			id: 'line-1',
			sheet_id: 'sheet-1',
			equipment_id: null,
			equipment_info: {
				rciTag: '26-0042',
				tag: 'CUST-9',
				machines: 'Nilfisk Scrubber',
				typeOfMachine: 'Floor Scrubber',
				serialNumber: 'SN-123',
				sku: 'SKU-456',
				size: 'SERV-MD',
				location: 'Warehouse A'
			},
			result: 'pass',
			workshop_id: 'WS-7',
			service: 'Service, Test and Tag, Tag',
			notes: 'Replaced squeegee',
			created_at: '2026-06-10T00:00:00Z',
			updated_at: '2026-06-10T00:00:00Z',
			machine_inspection_sheet_row_parts: [
				{
					id: 'part-1',
					sheet_row_id: 'line-1',
					sort_order: 0,
					sku: 'SQ-1',
					name: 'Blade',
					created_at: '',
					updated_at: ''
				}
			]
		};

		const row = deletedEquipmentLineToSheetRow(line);

		expect(row).toEqual({
			id: 'line-1',
			rciTag: '26-0042',
			tag: 'CUST-9',
			machines: 'Nilfisk Scrubber',
			typeOfMachine: 'Floor Scrubber',
			serialNumber: 'SN-123',
			sku: 'SKU-456',
			size: 'SERV-MD',
			active: false,
			onSheet: true,
			equipmentDeleted: true,
			location: 'Warehouse A',
			results: 'pass',
			workshopId: 'WS-7',
			service: 'Service, Test and Tag',
			parts: JSON.stringify([{ sku: 'SQ-1', name: 'Blade' }]),
			notes: 'Replaced squeegee'
		});
	});

	it('loads historical sheet lines with equipment_id = null alongside active equipments', async () => {
		const activeEquipment: EquipmentRow = {
			id: 'eq-active',
			company_id: 'comp-1',
			rci_tag: '26-0001',
			start_month: 1,
			frequency: 12,
			sort_order: 0,
			customer_tag: 'T-1',
			equipment_name: 'Karcher Washer',
			equipment_type: 'Pressure Washer',
			serial_number: 'KW-1',
			sku: 'SKU-1',
			size: 'SERV-SM',
			active: true,
			created_at: '',
			updated_at: ''
		};

		const sheet: DbSheetRow = {
			id: 'sheet-1',
			company_id: 'comp-1',
			name: 'June 2026',
			service_date: '2026-06-15',
			created_by_uid: null,
			created_by_email: null,
			created_at: '',
			updated_at: ''
		};

		const activeLine: SheetLineRow = {
			id: 'line-active',
			sheet_id: 'sheet-1',
			equipment_id: 'eq-active',
			equipment_info: {
				rciTag: '26-0001',
				tag: 'T-1',
				machines: 'Karcher Washer',
				typeOfMachine: 'Pressure Washer',
				serialNumber: 'KW-1',
				sku: 'SKU-1',
				size: 'SERV-SM',
				location: 'Dock'
			},
			result: 'pass',
			workshop_id: '',
			service: 'Service',
			notes: '',
			created_at: '',
			updated_at: '',
			machine_inspection_sheet_row_parts: []
		};

		const deletedLine: SheetLineRow = {
			id: 'line-deleted',
			sheet_id: 'sheet-1',
			equipment_id: null,
			equipment_info: {
				rciTag: '25-0099',
				tag: 'OLD-1',
				machines: 'Retired Polisher',
				typeOfMachine: 'Polisher',
				serialNumber: 'POL-99',
				sku: 'SKU-99',
				size: 'SERV-SM',
				location: 'Level 2'
			},
			result: 'fail',
			workshop_id: 'WS-99',
			service: 'Test and Tag',
			notes: 'Decommissioned after inspection',
			created_at: '',
			updated_at: '',
			machine_inspection_sheet_row_parts: []
		};

		installMock((op) => {
			if (op.table === 'machine_inspection_equipments') {
				return { data: [activeEquipment], error: null };
			}
			if (op.table === 'machine_inspection_equipment_placements') {
				return { data: [], error: null };
			}
			if (op.table === 'machine_inspection_locations') {
				return { data: [], error: null };
			}
			if (op.table === 'machine_inspection_sheets') {
				return { data: sheet, error: null };
			}
			if (op.table === 'machine_inspection_sheet_rows') {
				return { data: [activeLine, deletedLine], error: null };
			}
			return { data: [], error: null };
		});

		const result = await loadSheetRowsForCompany(SAMPLE_COMPANY, 'sheet-1');

		expect(result.rows).toHaveLength(2);
		expect(result.rows[0].id).toBe('eq-active');
		expect(result.rows[0].equipmentDeleted).toBeUndefined();
		expect(result.rows[1]).toMatchObject({
			id: 'line-deleted',
			rciTag: '25-0099',
			machines: 'Retired Polisher',
			active: false,
			onSheet: true,
			equipmentDeleted: true,
			results: 'fail',
			notes: 'Decommissioned after inspection'
		});
		expect(result.inactiveRows).toHaveLength(0);
	});

	it('skips equipment/placement upserts for equipmentDeleted rows and saves them with equipment_id = null', async () => {
		installMock((op) => {
			if (op.table === 'machine_inspection_sheets' && op.action === 'update') {
				return { data: null, error: null };
			}
			if (op.table === 'machine_inspection_sheet_rows' && op.action === 'delete') {
				return { data: null, error: null };
			}
			if (op.table === 'machine_inspection_sheet_rows' && op.action === 'insert') {
				return {
					data: [
						{ id: 'new-line-1', equipment_id: 'eq-active' },
						{ id: 'new-line-2', equipment_id: null },
						{ id: 'new-line-3', equipment_id: null }
					],
					error: null
				};
			}
			return { data: [], error: null };
		});

		const header: SheetHeader = {
			companyId: 'comp-1',
			company: 'Acme Cleaning',
			location: '',
			serviceDate: '2026-06-15',
			sheetName: 'June 2026',
			frequency: '12 monthly',
			sheetId: 'sheet-1'
		};

		const unchangedActiveRow: SheetRow = {
			id: 'eq-active',
			rciTag: '26-0001',
			tag: 'T-1',
			machines: 'Karcher Washer',
			typeOfMachine: 'Pressure Washer',
			serialNumber: 'KW-1',
			sku: 'SKU-1',
			size: 'SERV-SM',
			active: true,
			location: 'Dock',
			results: 'pass',
			workshopId: '',
			service: 'Service',
			parts: '',
			notes: ''
		};

		const deletedRow1: SheetRow = {
			id: 'line-deleted-1',
			rciTag: '25-0099',
			tag: 'OLD-1',
			machines: 'Retired Polisher',
			typeOfMachine: 'Polisher',
			serialNumber: 'POL-99',
			sku: 'SKU-99',
			size: 'SERV-SM',
			active: false,
			onSheet: true,
			equipmentDeleted: true,
			location: 'Level 2',
			results: 'fail',
			workshopId: 'WS-99',
			service: 'Test and Tag',
			parts: JSON.stringify([{ sku: 'P-1', name: 'Cord' }]),
			notes: 'First deleted'
		};

		const deletedRow2: SheetRow = {
			id: 'line-deleted-2',
			rciTag: '25-0100',
			tag: 'OLD-2',
			machines: 'Retired Vac',
			typeOfMachine: 'Vacuums',
			serialNumber: 'VAC-1',
			sku: 'SKU-100',
			size: 'SERV-SM',
			active: false,
			onSheet: true,
			equipmentDeleted: true,
			location: 'Level 3',
			results: 'pass',
			workshopId: '',
			service: 'Service',
			parts: JSON.stringify([{ sku: 'P-2', name: 'Filter' }]),
			notes: 'Second deleted'
		};

		const savedId = await persistSheet({
			header,
			rows: [unchangedActiveRow, deletedRow1, deletedRow2],
			company: SAMPLE_COMPANY,
			original: {
				rows: [unchangedActiveRow, deletedRow1, deletedRow2],
				frequency: '12 monthly'
			}
		});

		expect(savedId).toBe('sheet-1');

		const equipmentUpserts = recordedOps.filter(
			(op) => op.table === 'machine_inspection_equipments' && op.action === 'upsert'
		);
		const placementUpserts = recordedOps.filter(
			(op) => op.table === 'machine_inspection_equipment_placements' && op.action === 'upsert'
		);
		expect(equipmentUpserts).toHaveLength(0);
		expect(placementUpserts).toHaveLength(0);

		const rowInsert = recordedOps.find(
			(op) => op.table === 'machine_inspection_sheet_rows' && op.action === 'insert'
		);
		expect(rowInsert?.payload).toEqual([
			expect.objectContaining({
				equipment_id: 'eq-active',
				equipment_info: expect.objectContaining({ rciTag: '26-0001' })
			}),
			expect.objectContaining({
				equipment_id: null,
				equipment_info: expect.objectContaining({ rciTag: '25-0099', machines: 'Retired Polisher' })
			}),
			expect.objectContaining({
				equipment_id: null,
				equipment_info: expect.objectContaining({ rciTag: '25-0100', machines: 'Retired Vac' })
			})
		]);

		const partsInsert = recordedOps.find(
			(op) => op.table === 'machine_inspection_sheet_row_parts' && op.action === 'insert'
		);
		expect(partsInsert?.payload).toEqual([
			{ sheet_row_id: 'new-line-2', sort_order: 0, sku: 'P-1', name: 'Cord' },
			{ sheet_row_id: 'new-line-3', sort_order: 0, sku: 'P-2', name: 'Filter' }
		]);
	});

	it('matches parts correctly in saveSheet when multiple lines have equipment_id = null', async () => {
		installMock((op) => {
			if (op.table === 'machine_inspection_sheets' && op.action === 'insert') {
				return { data: { id: 'sheet-new' }, error: null };
			}
			if (op.table === 'machine_inspection_sheet_rows' && op.action === 'insert') {
				return {
					data: [
						{ id: 'row-a', equipment_id: null },
						{ id: 'row-b', equipment_id: null }
					],
					error: null
				};
			}
			return { data: [], error: null };
		});

		await saveSheet({
			company_id: 'comp-1',
			name: 'June 2026',
			service_date: '2026-06-15',
			lines: [
				{
					equipment_id: null,
					equipment_info: {
						rciTag: '25-0001',
						tag: '',
						machines: 'Machine A',
						typeOfMachine: '',
						serialNumber: '',
						sku: '',
						size: '',
						location: ''
					},
					result: 'pass',
					workshop_id: '',
					service: 'Service',
					parts: [{ sku: 'A-1', name: 'Part A' }],
					notes: ''
				},
				{
					equipment_id: null,
					equipment_info: {
						rciTag: '25-0002',
						tag: '',
						machines: 'Machine B',
						typeOfMachine: '',
						serialNumber: '',
						sku: '',
						size: '',
						location: ''
					},
					result: 'fail',
					workshop_id: '',
					service: 'Service',
					parts: [{ sku: 'B-1', name: 'Part B' }],
					notes: ''
				}
			]
		});

		const partsInsert = recordedOps.find(
			(op) => op.table === 'machine_inspection_sheet_row_parts' && op.action === 'insert'
		);
		expect(partsInsert?.payload).toEqual([
			{ sheet_row_id: 'row-a', sort_order: 0, sku: 'A-1', name: 'Part A' },
			{ sheet_row_id: 'row-b', sort_order: 0, sku: 'B-1', name: 'Part B' }
		]);
	});
});

describe('bulkDeleteEquipments', () => {
	beforeEach(() => {
		recordedOps.length = 0;
	});

	it('deletes from machine_inspection_equipments before machine_inspection_equipment_placements', async () => {
		installMock(() => ({ data: null, error: null }));

		await bulkDeleteEquipments('comp-1', ['26-0001', '26-0002']);

		expect(recordedOps.map((op) => `${op.table}:${op.action}`)).toEqual([
			'machine_inspection_equipments:delete',
			'machine_inspection_equipment_placements:delete'
		]);
	});

	it('aborts without deleting placements if equipment deletion fails', async () => {
		installMock((op) => {
			if (op.table === 'machine_inspection_equipments') {
				return { data: null, error: { message: 'FK violation' } };
			}
			return { data: null, error: null };
		});

		await expect(bulkDeleteEquipments('comp-1', ['26-0001'])).rejects.toThrow(
			'Failed to delete equipments: FK violation'
		);

		expect(recordedOps).toHaveLength(1);
		expect(recordedOps[0].table).toBe('machine_inspection_equipments');
	});
});
