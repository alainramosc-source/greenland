import {
  computeContainerBalanceSummary,
  fetchDistributorContainerBalances,
  getContainerPaymentAmount,
} from './distributor-order-balances';

describe('distributor container balances (CxC, Pagos & Mis Pagos parity)', () => {
  test('subtracts approved and pending container/mixed payments accurately (Gerardo Vargas DIST-009 scenario)', () => {
    const receptions = [
      { id: 'r1', distributor_id: 'dist-009', charge_amount: 600000 },
      { id: 'r2', distributor_id: 'dist-009', charge_amount: 650000 },
      { id: 'r3', distributor_id: 'dist-009', charge_amount: 620000 },
      { id: 'r4', distributor_id: 'dist-009', charge_amount: 625160 },
    ];
    const payments = [
      { id: 'p1', distributor_id: 'dist-009', status: 'approved', payment_type: 'containers', amount: 1500000, container_amount: 1500000 },
      { id: 'p2', distributor_id: 'dist-009', status: 'approved', payment_type: 'mixed', amount: 1000000, container_amount: 711274.26 },
      { id: 'p3', distributor_id: 'dist-009', status: 'approved', payment_type: 'order', amount: 500000, container_amount: 0 },
      { id: 'p4', distributor_id: 'dist-009', status: 'pending', payment_type: 'containers', amount: 83885.74, container_amount: 83885.74 },
      { id: 'p5', distributor_id: 'dist-009', status: 'rejected', payment_type: 'containers', amount: 250000, container_amount: 250000 },
    ];

    expect(getContainerPaymentAmount(payments[0])).toBe(1500000);
    expect(getContainerPaymentAmount(payments[1])).toBe(711274.26);
    expect(getContainerPaymentAmount(payments[2])).toBe(0);

    const summary = computeContainerBalanceSummary(receptions, payments);
    expect(summary.totalCharges).toBe(2495160);
    expect(summary.approvedPaid).toBe(2211274.26);
    expect(summary.pendingPaid).toBe(83885.74);
    expect(summary.balanceAfterApproved).toBe(283885.74);
    expect(summary.availableBalance).toBe(200000);
  });

  test('fetchDistributorContainerBalances aggregates across pages for CxC and Pagos parity', async () => {
    const recRows = [
      { id: '1', distributor_id: 'dist-009', charge_amount: 2495160 },
    ];
    const payRows = [
      { id: '1', distributor_id: 'dist-009', amount: 2211274.26, container_amount: 2211274.26, payment_type: 'containers', payment_date: '2026-12-10' },
    ];

    const makeBuilder = (rows) => {
      let afterId = null;
      const chain = {
        select: () => chain,
        eq: () => chain,
        not: () => chain,
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        gt: (_col, val) => {
          afterId = val;
          return chain;
        },
        then: (resolve) => {
          const slice = afterId === null ? rows : rows.filter((r) => r.id > afterId);
          return Promise.resolve(resolve({ data: slice, error: null }));
        },
      };
      return chain;
    };

    const mockSupabase = {
      from: (table) =>
        table === 'container_receptions' ? makeBuilder(recRows) : makeBuilder(payRows),
    };

    const { containerBalances } = await fetchDistributorContainerBalances(mockSupabase);
    const entry = containerBalances.get('dist-009');
    expect(entry).toEqual({
      totalCharges: 2495160,
      totalPaid: 2211274.26,
      receptionCount: 1,
      lastPayment: '2026-12-10',
    });

    // Combined with order balances ($3,586,800 billed / $2,181,080 paid) matches CxC exact totals:
    const combinedBilled = 3586800 + entry.totalCharges;
    const combinedPaid = 2181080 + entry.totalPaid;
    const combinedBalance = Math.round((combinedBilled - combinedPaid) * 100) / 100;
    expect(combinedBilled).toBe(6081960);
    expect(combinedPaid).toBe(4392354.26);
    expect(combinedBalance).toBe(1689605.74);
  });
});
