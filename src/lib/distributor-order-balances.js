function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function getContainerPaymentAmount(payment) {
  if (!payment || typeof payment !== 'object') return 0;
  if (payment.payment_type === 'containers') {
    return round2(payment.amount || 0);
  }
  if (payment.payment_type === 'mixed') {
    return round2(payment.container_amount || 0);
  }
  if (Number(payment.container_amount || 0) > 0) {
    return round2(payment.container_amount || 0);
  }
  return 0;
}

export function computeContainerBalanceSummary(receptions = [], payments = []) {
  const totalCharges = round2(
    (receptions || []).reduce((sum, r) => sum + Number(r?.charge_amount || 0), 0)
  );
  let approvedPaid = 0;
  let pendingPaid = 0;
  for (const p of payments || []) {
    const amt = getContainerPaymentAmount(p);
    if (amt <= 0) continue;
    if (p.status === 'approved') approvedPaid = round2(approvedPaid + amt);
    else if (p.status === 'pending') pendingPaid = round2(pendingPaid + amt);
  }
  const balanceAfterApproved = Math.max(round2(totalCharges - approvedPaid), 0);
  const availableBalance = Math.max(round2(totalCharges - approvedPaid - pendingPaid), 0);
  return {
    totalCharges,
    approvedPaid,
    pendingPaid,
    balanceAfterApproved,
    availableBalance,
  };
}

export async function fetchAllById(createQuery) {
  const rows = [];
  let lastId = null;

  while (true) {
    let query = createQuery().order('id').limit(1000);
    if (lastId !== null) query = query.gt('id', lastId);

    const { data, error } = await query;
    if (error) throw error;
    if (data.length === 0) return rows;

    rows.push(...data);
    lastId = data[data.length - 1].id;
  }
}

export async function fetchDistributorOrderBalances(supabase) {
  const [orders, payments] = await Promise.all([
    fetchAllById(() => supabase
      .from('orders')
      .select('id, order_number, distributor_id, total_amount')
      .neq('status', 'cancelled')
      .neq('status', 'rejected')),
    fetchAllById(() => supabase
      .from('order_payments')
      .select('id, order_id, amount, payment_date')),
  ]);

  const balances = new Map();
  const orderDistributors = new Map();
  const orderNumbers = {};

  for (const order of orders) {
    if (!balances.has(order.distributor_id)) {
      balances.set(order.distributor_id, {
        totalOrders: 0, totalPaid: 0, orderCount: 0, lastPayment: null,
      });
    }
    const balance = balances.get(order.distributor_id);
    balance.totalOrders += Number(order.total_amount || 0);
    balance.orderCount += 1;
    orderDistributors.set(order.id, balance);
    orderNumbers[order.id] = { order_number: order.order_number, total_amount: order.total_amount };
  }

  for (const payment of payments) {
    const balance = orderDistributors.get(payment.order_id);
    if (!balance) continue;
    balance.totalPaid += Number(payment.amount || 0);
    if (payment.payment_date && (!balance.lastPayment || payment.payment_date > balance.lastPayment)) {
      balance.lastPayment = payment.payment_date;
    }
  }

  return { balances, orderNumbers };
}

export async function fetchDistributorContainerBalances(supabase) {
  const [receptions, containerPayments] = await Promise.all([
    fetchAllById(() => supabase
      .from('container_receptions')
      .select('id, distributor_id, charge_amount')
      .eq('status', 'completed')
      .not('distributor_id', 'is', null)),
    fetchAllById(() => supabase
      .from('distributor_payments')
      .select('id, distributor_id, amount, container_amount, payment_type, payment_date')
      .eq('status', 'approved')
      .in('payment_type', ['containers', 'mixed'])),
  ]);

  const containerBalances = new Map();
  const ensure = (distId) => {
    if (!containerBalances.has(distId)) {
      containerBalances.set(distId, {
        totalCharges: 0,
        totalPaid: 0,
        receptionCount: 0,
        lastPayment: null,
      });
    }
    return containerBalances.get(distId);
  };

  for (const rec of receptions) {
    if (!rec?.distributor_id) continue;
    const entry = ensure(rec.distributor_id);
    entry.totalCharges = round2(entry.totalCharges + Number(rec.charge_amount || 0));
    entry.receptionCount += 1;
  }

  for (const cp of containerPayments) {
    if (!cp?.distributor_id) continue;
    const entry = ensure(cp.distributor_id);
    entry.totalPaid = round2(entry.totalPaid + getContainerPaymentAmount(cp));
    if (cp.payment_date && (!entry.lastPayment || cp.payment_date > entry.lastPayment)) {
      entry.lastPayment = cp.payment_date;
    }
  }

  return { containerBalances, receptions, containerPayments };
}
