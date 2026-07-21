export const MAX_VALUE = 100;

export const FORMATS = {
  first: {
    title: "First-price auction",
    kicker: "Sealed bids",
    description: "Highest bid wins and pays its own bid.",
    family: "pay-your-bid",
  },
  second: {
    title: "Second-price auction",
    kicker: "Sealed bids",
    description: "Highest bid wins but pays the second-highest bid.",
    family: "runner-up-price",
  },
  english: {
    title: "English auction",
    kicker: "Open ascending",
    description: "Price rises until only the highest-value bidder remains.",
    family: "runner-up-price",
  },
  dutch: {
    title: "Dutch auction",
    kicker: "Open descending",
    description: "Price falls until the first bidder accepts it.",
    family: "pay-your-bid",
  },
};

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function cdf(value, distribution = "uniform", maxValue = MAX_VALUE) {
  const x = clamp(value / maxValue, 0, 1);

  if (distribution === "high") {
    return x ** 2;
  }

  if (distribution === "low") {
    return 1 - (1 - x) ** 2;
  }

  return x;
}

export function sampleValue(
  distribution = "uniform",
  random = Math.random,
  maxValue = MAX_VALUE,
) {
  const u = random();

  if (distribution === "high") {
    return maxValue * Math.sqrt(u);
  }

  if (distribution === "low") {
    return maxValue * (1 - Math.sqrt(1 - u));
  }

  return maxValue * u;
}

function integrate(fn, start, end, steps = 80) {
  if (end <= start) return 0;

  const evenSteps = steps % 2 === 0 ? steps : steps + 1;
  const width = (end - start) / evenSteps;
  let total = fn(start) + fn(end);

  for (let index = 1; index < evenSteps; index += 1) {
    total += fn(start + index * width) * (index % 2 === 0 ? 2 : 4);
  }

  return (total * width) / 3;
}

export function equilibriumBid({
  value,
  bidders,
  format,
  reserve = 0,
  distribution = "uniform",
  maxValue = MAX_VALUE,
}) {
  const safeValue = clamp(value, 0, maxValue);
  const safeReserve = clamp(reserve, 0, maxValue);

  if (safeValue < safeReserve) return 0;
  if (FORMATS[format].family === "runner-up-price") return safeValue;
  if (safeValue === safeReserve) return safeReserve;

  if (distribution === "uniform") {
    const reserveTerm =
      safeReserve ** bidders /
      (bidders * safeValue ** (bidders - 1));
    return ((bidders - 1) / bidders) * safeValue + reserveTerm;
  }

  const probability = cdf(safeValue, distribution, maxValue) ** (bidders - 1);
  if (probability === 0) return safeReserve;

  const area = integrate(
    (point) => cdf(point, distribution, maxValue) ** (bidders - 1),
    safeReserve,
    safeValue,
  );

  return clamp(safeValue - area / probability, safeReserve, safeValue);
}

export function settleAuction({
  values,
  format,
  reserve = 0,
  distribution = "uniform",
  maxValue = MAX_VALUE,
}) {
  const bidders = values.length;
  const entries = values
    .map((value, index) => ({
      index,
      value,
      bid: equilibriumBid({
        value,
        bidders,
        format,
        reserve,
        distribution,
        maxValue,
      }),
    }))
    .sort((left, right) => right.value - left.value || left.index - right.index);

  const top = entries[0];
  if (!top || top.value < reserve) {
    return {
      sold: false,
      winnerIndex: null,
      winnerValue: 0,
      winningBid: 0,
      price: 0,
      surplus: 0,
      entries: entries.sort((left, right) => left.index - right.index),
    };
  }

  const secondValue = entries[1]?.value ?? 0;
  const price =
    FORMATS[format].family === "runner-up-price"
      ? Math.max(reserve, secondValue)
      : top.bid;

  return {
    sold: true,
    winnerIndex: top.index,
    winnerValue: top.value,
    winningBid: top.bid,
    price,
    surplus: top.value - price,
    entries: entries.sort((left, right) => left.index - right.index),
  };
}

export function expectedUniformRevenue({
  bidders,
  reserve = 0,
  maxValue = MAX_VALUE,
}) {
  const q = clamp(reserve / maxValue, 0, 1);
  const exactlyOneAbove = bidders * (1 - q) * q ** (bidders - 1);
  const reserveRevenue = reserve * exactlyOneAbove;
  const secondOrderRevenue =
    maxValue *
    bidders *
    (bidders - 1) *
    ((1 - q ** bidders) / bidders -
      (1 - q ** (bidders + 1)) / (bidders + 1));

  return reserveRevenue + secondOrderRevenue;
}

export function createSeededRandom(seed = 123456789) {
  let state = seed >>> 0;

  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

export function simulateRevenue({
  bidders,
  reserve = 0,
  distribution = "uniform",
  iterations = 5000,
  seed = 2407,
}) {
  const random = createSeededRandom(seed);
  const totals = {
    first: 0,
    second: 0,
    english: 0,
    dutch: 0,
  };

  for (let round = 0; round < iterations; round += 1) {
    const values = Array.from({ length: bidders }, () =>
      sampleValue(distribution, random),
    );

    for (const format of Object.keys(totals)) {
      totals[format] += settleAuction({
        values,
        format,
        reserve,
        distribution,
      }).price;
    }
  }

  return Object.fromEntries(
    Object.entries(totals).map(([format, total]) => [
      format,
      total / iterations,
    ]),
  );
}

export function formatMoney(value, digits = 0) {
  return `$${Number(value).toFixed(digits)}`;
}
