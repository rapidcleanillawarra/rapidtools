import { beforeEach, describe, expect, it, vi } from 'vitest';

type RecordedOp = {
	table: string;
	action: 'select' | 'insert' | 'upsert' | 'update' | 'delete';
	payload?: unknown;
	filters: Record<string, unknown>;
	limitCount?: number;
};

type QueryResult = { data?: unknown; error: { message: string; code?: string } | null };
type MockHandler = (op: RecordedOp) => QueryResult;

const { recordedOps, setHandler, runHandler } = vi.hoisted(() => {
	const ops: RecordedOp[] = [];
	let currentHandler: MockHandler = () => ({ data: null, error: null });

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
			limit: (count: number) => {
				op.limitCount = count;
				return builder;
			},
			maybeSingle: () => {
				recordedOps.push(op);
				return Promise.resolve(runHandler(op));
			},
			then: (
				onFulfilled?: (value: QueryResult) => unknown,
				onRejected?: (reason: unknown) => unknown
			) => {
				recordedOps.push(op);
				return Promise.resolve(runHandler(op)).then(onFulfilled, onRejected);
			}
		};

		return builder;
	};

	return {
		supabase: {
			from: (table: string) => makeBuilder(table)
		}
	};
});

import { markInvoiceEmailInitialized } from './invoiceTracking';

describe('markInvoiceEmailInitialized', () => {
	beforeEach(() => {
		recordedOps.length = 0;
		setHandler(() => ({ data: null, error: null }));
	});

	it('updates an existing tracking record with email_initialized = true', async () => {
		setHandler((op) => {
			if (op.action === 'select') {
				return { data: { id: '1', email_initialized: false }, error: null };
			}
			return { data: null, error: null };
		});

		const result = await markInvoiceEmailInitialized('INV-1001');

		expect(result).toEqual({ success: true });
		expect(recordedOps).toHaveLength(2);
		expect(recordedOps[0]).toMatchObject({
			table: 'orders_past_due_accounts_invoice_tracking',
			action: 'select',
			filters: { order_id: 'INV-1001' },
			limitCount: 1
		});
		expect(recordedOps[1]).toMatchObject({
			table: 'orders_past_due_accounts_invoice_tracking',
			action: 'update',
			filters: { order_id: 'INV-1001' },
			payload: expect.objectContaining({
				email_initialized: true,
				updated_at: expect.any(String)
			})
		});
	});

	it('inserts a new tracking record when none exists', async () => {
		setHandler(() => ({ data: null, error: null }));

		const result = await markInvoiceEmailInitialized('INV-1002');

		expect(result).toEqual({ success: true });
		expect(recordedOps).toHaveLength(2);
		expect(recordedOps[0]).toMatchObject({
			table: 'orders_past_due_accounts_invoice_tracking',
			action: 'select',
			filters: { order_id: 'INV-1002' },
			limitCount: 1
		});
		expect(recordedOps[1]).toMatchObject({
			table: 'orders_past_due_accounts_invoice_tracking',
			action: 'insert',
			payload: {
				order_id: 'INV-1002',
				email_initialized: true,
				does_exists: true,
				completed: false
			}
		});
	});

	it('returns an error without writing when the lookup query fails', async () => {
		setHandler((op) => {
			if (op.action === 'select') {
				return { data: null, error: { message: 'permission denied for table' } };
			}
			return { data: null, error: null };
		});

		const result = await markInvoiceEmailInitialized('INV-1003');

		expect(result).toEqual({
			success: false,
			error: 'permission denied for table'
		});
		expect(recordedOps).toHaveLength(1);
		expect(recordedOps[0].action).toBe('select');
	});

	it('returns an error when inserting a tracking row violates RLS', async () => {
		const rlsMessage =
			'new row violates row-level security policy for table "orders_past_due_accounts_invoice_tracking"';
		setHandler((op) => {
			if (op.action === 'select') {
				return { data: null, error: null };
			}
			return { data: null, error: { message: rlsMessage } };
		});

		const result = await markInvoiceEmailInitialized('INV-1004');

		expect(result).toEqual({
			success: false,
			error: rlsMessage
		});
		expect(recordedOps).toHaveLength(2);
		expect(recordedOps[1].action).toBe('insert');
	});
});
