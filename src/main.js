import {
  ArrowRight,
  Check,
  createIcons,
  Dices,
  Equal,
  ExternalLink,
  Eye,
  EyeOff,
  Gavel,
  Github,
  Minus,
  Play,
  Plus,
  RadioTower,
  RotateCcw,
  Trophy,
  Users,
} from "lucide";

import {
  FORMATS,
  MAX_VALUE,
  clamp,
  equilibriumBid,
  expectedUniformRevenue,
  formatMoney,
  sampleValue,
  settleAuction,
  simulateRevenue,
} from "./auction.js";
import "./style.css";

const BIDDER_COLORS = [
  "#167d5a",
  "#2463eb",
  "#e05a47",
  "#d1951d",
  "#7357a8",
  "#0d8291",
  "#ba4f82",
  "#65701b",
];

const DEFAULT_STATE = {
  format: "first",
  distribution: "uniform",
  bidders: 4,
  reserve: 0,
  values: [84, 68, 51, 33],
  running: false,
  clockPrice: null,
  commonValue: 60,
  signalNoise: 25,
  signals: [82, 69, 55, 37],
};

const state = structuredClone(DEFAULT_STATE);
let animationFrame = null;

const element = (id) => document.getElementById(id);
const appIcons = {
  ArrowRight,
  Check,
  Dices,
  Equal,
  ExternalLink,
  Eye,
  EyeOff,
  Gavel,
  Github,
  Minus,
  Play,
  Plus,
  RadioTower,
  RotateCcw,
  Trophy,
  Users,
};

function bidderName(index) {
  return `Bidder ${String.fromCharCode(65 + index)}`;
}

function positionOnTrack(percent, leftInset, rightInset) {
  const insetCorrection = ((leftInset + rightInset) * percent) / 100;
  return `calc(${leftInset}px + ${percent}% - ${insetCorrection}px)`;
}

function randomValues(count, distribution = state.distribution) {
  return Array.from({ length: count }, () =>
    Math.round(sampleValue(distribution)),
  );
}

function syncValues(count) {
  const next = state.values.slice(0, count);
  while (next.length < count) {
    next.push(Math.round(sampleValue(state.distribution)));
  }
  state.values = next;
}

function renderFormatControls() {
  document.querySelectorAll("[data-format]").forEach((button) => {
    const selected = button.dataset.format === state.format;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

function renderValueControls() {
  element("value-controls").innerHTML = state.values
    .map(
      (value, index) => `
        <label class="bidder-slider" style="--bidder-color: ${BIDDER_COLORS[index]}">
          <span>
            <i class="bidder-dot"></i>
            ${bidderName(index)}
          </span>
          <input
            type="range"
            min="0"
            max="${MAX_VALUE}"
            step="1"
            value="${value}"
            data-value-index="${index}"
          />
          <output>${formatMoney(value)}</output>
        </label>
      `,
    )
    .join("");

  document.querySelectorAll("[data-value-index]").forEach((input) => {
    input.addEventListener("input", (event) => {
      const index = Number(event.currentTarget.dataset.valueIndex);
      state.values[index] = Number(event.currentTarget.value);
      event.currentTarget
        .closest(".bidder-slider")
        .querySelector("output").textContent = formatMoney(state.values[index]);
      stopAnimation();
      renderOutcome();
    });
  });
}

function getOutcome() {
  return settleAuction({
    values: state.values,
    format: state.format,
    reserve: state.reserve,
    distribution: state.distribution,
  });
}

function renderBidderLanes(outcome) {
  const clockFormats = ["english", "dutch"];
  const showClock = clockFormats.includes(state.format) && state.running;
  const currentClock = state.clockPrice ?? 0;

  element("bidder-lanes").innerHTML = outcome.entries
    .map((entry) => {
      const isWinner = outcome.sold && entry.index === outcome.winnerIndex;
      const activeAtClock =
        state.format === "english"
          ? entry.value >= currentClock
          : entry.bid <= currentClock;
      const statusClass = showClock
        ? activeAtClock
          ? "is-active"
          : "is-out"
        : isWinner
          ? "is-winner"
          : "";

      return `
        <div
          class="bidder-lane ${statusClass}"
          style="--bidder-color: ${BIDDER_COLORS[entry.index]}"
        >
          <div class="lane-name">
            <i class="bidder-dot"></i>
            <span>${bidderName(entry.index).replace("Bidder ", "")}</span>
          </div>
          <div class="lane-track">
            <div class="value-bar" style="width: ${entry.value}%"></div>
            <div class="bid-marker" style="left: ${entry.bid}%">
              <span>${formatMoney(entry.bid)}</span>
            </div>
          </div>
          <div class="lane-value">
            <span>value</span>
            <strong>${formatMoney(entry.value)}</strong>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderMetrics(outcome) {
  if (!outcome.sold) {
    element("winner-metric").textContent = "No sale";
    element("price-metric").textContent = "$0";
    element("surplus-metric").textContent = "$0";
    element("efficiency-metric").textContent = "Held";
    return;
  }

  element("winner-metric").textContent = bidderName(outcome.winnerIndex);
  element("price-metric").textContent = formatMoney(outcome.price);
  element("surplus-metric").textContent = formatMoney(outcome.surplus);
  element("efficiency-metric").textContent = "100%";
}

function renderOutcomeCopy(outcome) {
  if (!outcome.sold) {
    element("outcome-copy").innerHTML = `Every value is below the ${formatMoney(
      state.reserve,
    )} reserve, so the seller keeps the item.`;
    return;
  }

  const winner = bidderName(outcome.winnerIndex);
  const isRunnerUp = FORMATS[state.format].family === "runner-up-price";
  const priceReason = isRunnerUp
    ? `the runner-up or reserve sets a ${formatMoney(outcome.price)} price`
    : `its equilibrium bid is ${formatMoney(outcome.price)}`;

  element("outcome-copy").innerHTML = `<strong>${winner}</strong> has the highest value; ${priceReason}.`;
}

function chartPath(points, width, height, padding) {
  return points
    .map(([x, y], index) => {
      const px = padding + (x / MAX_VALUE) * (width - padding * 2);
      const py = height - padding - (y / MAX_VALUE) * (height - padding * 2);
      return `${index === 0 ? "M" : "L"} ${px.toFixed(2)} ${py.toFixed(2)}`;
    })
    .join(" ");
}

function renderStrategyChart() {
  const width = 760;
  const height = 280;
  const padding = 34;
  const points = Array.from({ length: 51 }, (_, index) => {
    const value = index * 2;
    return [
      value,
      equilibriumBid({
        value,
        bidders: state.bidders,
        format: state.format,
        reserve: state.reserve,
        distribution: state.distribution,
      }),
    ];
  });
  const bidPath = chartPath(points, width, height, padding);
  const valuePath = chartPath(
    [
      [0, 0],
      [100, 100],
    ],
    width,
    height,
    padding,
  );
  const reserveX =
    padding + (state.reserve / MAX_VALUE) * (width - padding * 2);
  const gridValues = [0, 25, 50, 75, 100];

  element("strategy-chart").innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" aria-hidden="true">
      ${gridValues
        .map((tick) => {
          const x = padding + (tick / 100) * (width - padding * 2);
          const y = height - padding - (tick / 100) * (height - padding * 2);
          return `
            <line class="grid-line" x1="${padding}" y1="${y}" x2="${
              width - padding
            }" y2="${y}" />
            <line class="grid-line" x1="${x}" y1="${padding}" x2="${x}" y2="${
              height - padding
            }" />
            <text x="${x}" y="${height - 9}" text-anchor="middle">$${tick}</text>
          `;
        })
        .join("")}
      <path class="value-path" d="${valuePath}" />
      <path class="bid-path" d="${bidPath}" />
      ${
        state.reserve > 0
          ? `<line class="chart-reserve" x1="${reserveX}" y1="${padding}" x2="${reserveX}" y2="${
              height - padding
            }" />`
          : ""
      }
      <text class="axis-title" x="${width / 2}" y="${height - 1}" text-anchor="middle">bidder value</text>
    </svg>
  `;
}

function renderMath(outcome) {
  const payYourBid = FORMATS[state.format].family === "pay-your-bid";
  const winnerEntry = outcome.entries.find(
    (entry) => entry.index === outcome.winnerIndex,
  );

  if (payYourBid) {
    element("math-title").textContent = "Balance margin against winning";
    element("math-copy").textContent =
      "A lower bid earns more if you win, but reduces the chance that you win. Equilibrium balances both forces.";

    if (state.distribution === "uniform" && state.reserve === 0) {
      element("formula-code").textContent = "b(v) = (n - 1) / n x v";
      element("formula-note").textContent =
        "Uniform values, no reserve price";
    } else {
      element("formula-code").textContent =
        "b(v) = v - integral[F(x)^(n-1)] / F(v)^(n-1)";
      element("formula-note").textContent =
        "Integrate from the reserve to the bidder's value";
    }
    element("strategy-heading").textContent = "Why the bid sits below value";
    element("equivalence-copy").textContent =
      state.format === "first"
        ? "A Dutch auction creates the same strategic problem: choose one price at which to stop the clock."
        : "A first-price sealed bid creates the same strategic problem: choose one price without seeing rivals.";
  } else {
    element("math-title").textContent = "Let the runner-up set the price";
    element("math-copy").textContent =
      "Your bid determines whether you win, but not what you pay when you win. Bidding your true value avoids both bad wins and missed good wins.";
    element("formula-code").textContent = "b(v) = v";
    element("formula-note").textContent =
      "Truth-telling is a weakly dominant strategy";
    element("strategy-heading").textContent = "Why truthful bidding works";
    element("equivalence-copy").textContent =
      state.format === "second"
        ? "An English auction reaches the same outcome as bidders exit at their true values."
        : "A second-price sealed auction reaches the same outcome without revealing the path.";
  }

  if (!outcome.sold || !winnerEntry) {
    element("worked-value").textContent = "Reserve binds";
    element("worked-bid").textContent = "No sale";
    element("worked-copy").textContent =
      "The item stays with the seller when no value clears the reserve.";
    return;
  }

  element("worked-value").textContent =
    `${formatMoney(winnerEntry.value)} value`;
  element("worked-bid").textContent =
    `${formatMoney(winnerEntry.bid)} bid`;
  element("worked-copy").textContent = payYourBid
    ? `The ${formatMoney(outcome.surplus)} gap is the profit if this bidder wins.`
    : `The winner pays ${formatMoney(outcome.price)}, set by the runner-up or reserve.`;
}

function renderClock() {
  const marker = element("clock-marker");
  const isClockFormat = ["english", "dutch"].includes(state.format);
  marker.classList.toggle("visible", isClockFormat && state.running);

  if (!isClockFormat || !state.running) return;

  const price = clamp(state.clockPrice ?? 0, 0, MAX_VALUE);
  marker.style.left = positionOnTrack(price, 48, 45);
  element("clock-label").textContent = formatMoney(price);
}

function renderOutcome() {
  const format = FORMATS[state.format];
  const outcome = getOutcome();

  element("format-kicker").textContent = format.kicker;
  element("format-title").textContent = format.title;
  element("format-description").textContent = format.description;
  element("reserve-line").style.left = positionOnTrack(state.reserve, 48, 45);
  element("reserve-line").classList.toggle("hidden", state.reserve === 0);
  renderBidderLanes(outcome);
  renderMetrics(outcome);
  renderOutcomeCopy(outcome);
  renderMath(outcome);
  renderStrategyChart();
  renderClock();
}

function renderRevenueComparison() {
  const results = simulateRevenue({
    bidders: state.bidders,
    reserve: state.reserve,
    distribution: state.distribution,
    iterations: 4500,
    seed: 2407 + state.bidders * 11 + state.reserve,
  });
  const labels = {
    first: "First-price",
    second: "Second-price",
    english: "English",
    dutch: "Dutch",
  };
  const maxRevenue = Math.max(...Object.values(results), 1);

  element("revenue-chart").innerHTML = Object.entries(results)
    .map(
      ([format, revenue]) => `
        <div class="revenue-row">
          <span>${labels[format]}</span>
          <div class="revenue-track">
            <div
              class="revenue-bar ${format}"
              style="width: ${(revenue / maxRevenue) * 100}%"
            ></div>
          </div>
          <strong>${formatMoney(revenue, 2)}</strong>
        </div>
      `,
    )
    .join("");

  const benchmark =
    state.distribution === "uniform"
      ? expectedUniformRevenue({
          bidders: state.bidders,
          reserve: state.reserve,
        })
      : Object.values(results).reduce((sum, value) => sum + value, 0) / 4;

  element("revenue-equation").textContent = formatMoney(benchmark, 2);
  element("revenue-equation-note").textContent =
    state.distribution === "uniform"
      ? `exact expectation with ${state.bidders} bidders and a ${formatMoney(
          state.reserve,
        )} reserve`
      : `simulated expectation with ${state.bidders} bidders`;
}

function renderControls() {
  element("distribution").value = state.distribution;
  element("bidder-count").textContent = state.bidders;
  element("reserve-slider").value = state.reserve;
  element("reserve-output").textContent = formatMoney(state.reserve);
  element("remove-bidder").disabled = state.bidders <= 2;
  element("add-bidder").disabled = state.bidders >= 8;
  renderFormatControls();
  renderValueControls();
}

function renderAll() {
  renderControls();
  renderOutcome();
  renderRevenueComparison();
  renderCommonValue();
  createIcons({ icons: appIcons });
}

function stopAnimation() {
  if (animationFrame) {
    cancelAnimationFrame(animationFrame);
    animationFrame = null;
  }
  state.running = false;
  state.clockPrice = null;
  element("run-button").disabled = false;
}

function runAuctionAnimation() {
  stopAnimation();
  state.values = randomValues(state.bidders);
  renderValueControls();
  state.running = true;
  element("run-button").disabled = true;

  const outcome = getOutcome();
  const duration = 1600;
  const startedAt = performance.now();
  const targetPrice = outcome.sold ? outcome.price : state.reserve;

  function tick(now) {
    const progress = clamp((now - startedAt) / duration, 0, 1);
    const eased = 1 - (1 - progress) ** 3;

    if (state.format === "english") {
      state.clockPrice = targetPrice * eased;
    } else if (state.format === "dutch") {
      state.clockPrice = 100 - (100 - targetPrice) * eased;
    } else {
      state.clockPrice = null;
    }

    renderOutcome();

    if (progress < 1) {
      animationFrame = requestAnimationFrame(tick);
    } else {
      animationFrame = null;
      state.running = false;
      state.clockPrice = null;
      element("run-button").disabled = false;
      renderOutcome();
      renderRevenueComparison();
    }
  }

  animationFrame = requestAnimationFrame(tick);
}

function drawSignals() {
  const low = state.commonValue - state.signalNoise;
  const high = state.commonValue + state.signalNoise;
  state.signals = Array.from({ length: state.bidders }, () =>
    Math.round(clamp(low + Math.random() * (high - low), 0, 100)),
  );
}

function renderCommonValue() {
  element("common-value-slider").value = state.commonValue;
  element("common-value-output").textContent = formatMoney(state.commonValue);
  element("noise-slider").value = state.signalNoise;
  element("noise-output").textContent = `+/- ${formatMoney(state.signalNoise)}`;
  element("true-value-line").style.left = positionOnTrack(
    state.commonValue,
    34,
    42,
  );

  const maxSignal = Math.max(...state.signals);
  const winningIndex = state.signals.indexOf(maxSignal);
  const profit = state.commonValue - maxSignal;

  element("signal-lanes").innerHTML = state.signals
    .map(
      (signal, index) => `
        <div
          class="signal-lane ${index === winningIndex ? "winner" : ""}"
          style="--bidder-color: ${BIDDER_COLORS[index]}"
        >
          <span>${String.fromCharCode(65 + index)}</span>
          <div class="signal-track">
            <i style="left: ${signal}%"></i>
          </div>
          <strong>${formatMoney(signal)}</strong>
        </div>
      `,
    )
    .join("");

  element("naive-bid").textContent = formatMoney(maxSignal);
  element("curse-profit").textContent =
    `${profit >= 0 ? "+" : "-"}${formatMoney(Math.abs(profit))}`;
  element("curse-profit").classList.toggle("positive", profit >= 0);
  element("curse-explanation").textContent =
    profit < 0
      ? `${bidderName(winningIndex)} overpaid by ${formatMoney(
          Math.abs(profit),
        )}; winning selected the most optimistic error.`
      : `${bidderName(winningIndex)} still has ${formatMoney(
          profit,
        )} of value, but the highest signal remains the optimistic extreme.`;
}

function resetState() {
  stopAnimation();
  Object.assign(state, structuredClone(DEFAULT_STATE));
  renderAll();
}

function bindEvents() {
  element("format-tabs").addEventListener("click", (event) => {
    const button = event.target.closest("[data-format]");
    if (!button) return;
    stopAnimation();
    state.format = button.dataset.format;
    renderFormatControls();
    renderOutcome();
  });

  element("distribution").addEventListener("change", (event) => {
    state.distribution = event.currentTarget.value;
    state.values = randomValues(state.bidders);
    renderValueControls();
    renderOutcome();
    renderRevenueComparison();
  });

  element("reserve-slider").addEventListener("input", (event) => {
    stopAnimation();
    state.reserve = Number(event.currentTarget.value);
    element("reserve-output").textContent = formatMoney(state.reserve);
    renderOutcome();
    renderRevenueComparison();
  });

  element("add-bidder").addEventListener("click", () => {
    state.bidders = clamp(state.bidders + 1, 2, 8);
    syncValues(state.bidders);
    drawSignals();
    renderAll();
  });

  element("remove-bidder").addEventListener("click", () => {
    state.bidders = clamp(state.bidders - 1, 2, 8);
    syncValues(state.bidders);
    drawSignals();
    renderAll();
  });

  element("resample-button").addEventListener("click", () => {
    stopAnimation();
    state.values = randomValues(state.bidders);
    renderValueControls();
    renderOutcome();
  });

  element("run-button").addEventListener("click", runAuctionAnimation);
  element("reset-button").addEventListener("click", resetState);

  element("common-value-slider").addEventListener("input", (event) => {
    state.commonValue = Number(event.currentTarget.value);
    drawSignals();
    renderCommonValue();
  });

  element("noise-slider").addEventListener("input", (event) => {
    state.signalNoise = Number(event.currentTarget.value);
    drawSignals();
    renderCommonValue();
  });

  element("signals-button").addEventListener("click", () => {
    drawSignals();
    renderCommonValue();
  });
}

bindEvents();
renderAll();
