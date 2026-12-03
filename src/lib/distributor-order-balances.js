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
