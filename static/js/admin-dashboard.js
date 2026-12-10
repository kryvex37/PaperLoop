(() => {
  "use strict";

  const search = document.getElementById("nav-filter");
  if (!search) return;
  const sidebar = document.getElementById("nav-sidebar");
  const sidebarToggle = document.getElementById("toggle-nav-sidebar");

  function syncSidebarToggle() {
    if (sidebarToggle && sidebar) {
      sidebarToggle.setAttribute("aria-expanded", sidebar.getAttribute("aria-expanded") || "true");
    }
  }
  syncSidebarToggle();
  sidebarToggle?.addEventListener("click", () => requestAnimationFrame(syncSidebarToggle));

  function numberList(value) {
    return (value || "").split(",").filter(Boolean).map((item) => Number(item));
  }

  function smoothPath(coords) {
    if (!coords.length) return "";
    if (coords.length === 1) return `M${coords[0][0].toFixed(1)},${coords[0][1].toFixed(1)}`;
    let d = `M${coords[0][0].toFixed(1)},${coords[0][1].toFixed(1)}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const [x0, y0] = coords[i];
      const [x1, y1] = coords[i + 1];
      const cx = ((x0 + x1) / 2).toFixed(1);
      d += ` C${cx},${y0.toFixed(1)} ${cx},${y1.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
    }
    return d;
  }

  function enhanceSparklines() {
    const svgNs = "http://www.w3.org/2000/svg";
    document.querySelectorAll(".admin-kpi-bottom svg").forEach((svg, idx) => {
      const strokePath = svg.querySelector("path");
      if (!strokePath || svg.dataset.enhanced) return;
      svg.dataset.enhanced = "1";
      const d = strokePath.getAttribute("d") || "";
      const nums = d.match(/-?\d+(?:\.\d+)?/g);
      if (!nums || nums.length < 4) return;
      const firstX = nums[0];
      const lastX = nums[nums.length - 2];
      const lastY = nums[nums.length - 1];

      const defs = document.createElementNS(svgNs, "defs");
      const grad = document.createElementNS(svgNs, "linearGradient");
      const gradId = `kpi-spark-fill-${idx}`;
      grad.setAttribute("id", gradId);
      grad.setAttribute("x1", "0");
      grad.setAttribute("y1", "0");
      grad.setAttribute("x2", "0");
      grad.setAttribute("y2", "1");

      const stop1 = document.createElementNS(svgNs, "stop");
      stop1.setAttribute("offset", "0%");
      stop1.setAttribute("stop-color", "var(--color-primary)");
      stop1.setAttribute("stop-opacity", "0.26");

      const stop2 = document.createElementNS(svgNs, "stop");
      stop2.setAttribute("offset", "100%");
      stop2.setAttribute("stop-color", "var(--color-primary)");
      stop2.setAttribute("stop-opacity", "0.0");

      grad.appendChild(stop1);
      grad.appendChild(stop2);
      defs.appendChild(grad);
      svg.insertBefore(defs, strokePath);

      const areaPath = document.createElementNS(svgNs, "path");
      areaPath.setAttribute("d", `${d} L${lastX},38 L${firstX},38 Z`);
      areaPath.setAttribute("fill", `url(#${gradId})`);
      svg.insertBefore(areaPath, strokePath);

      const dot = document.createElementNS(svgNs, "circle");
      dot.setAttribute("cx", lastX);
      dot.setAttribute("cy", lastY);
      dot.setAttribute("r", "3.2");
      dot.setAttribute("fill", "var(--color-primary)");
      dot.setAttribute("stroke", "var(--color-card-bg)");
      dot.setAttribute("stroke-width", "1.5");
      svg.appendChild(dot);
    });
  }
  enhanceSparklines();

  function updateLineRange(count) {
    const chart = document.querySelector('[data-admin-chart="line"]');
    if (!chart) return;
    const svg = chart.querySelector("svg");
    const areasGroup = svg?.querySelector("[data-admin-chart-areas]");
    const pointsGroup = svg?.querySelector("[data-admin-chart-points]");
    if (areasGroup) areasGroup.innerHTML = "";
    if (pointsGroup) pointsGroup.innerHTML = "";

    const allSeries = [...chart.querySelectorAll("path[data-chart-values]")].map((path) => ({
      path,
      color: path.dataset.seriesColor || "primary",
      values: numberList(path.dataset.chartValues).slice(-count),
    }));
    const peak = Math.max(1, ...allSeries.flatMap((series) => series.values));
    const svgNs = "http://www.w3.org/2000/svg";

    allSeries.forEach(({ path, color, values }) => {
      const coords = values.map((value, index) => {
        const x = 18 + index * 684 / Math.max(1, values.length - 1);
        const y = 206 - value / peak * 174;
        return [x, y];
      });
      const lineD = smoothPath(coords);
      path.setAttribute("d", lineD);

      if (areasGroup && coords.length) {
        const area = document.createElementNS(svgNs, "path");
        const firstX = coords[0][0].toFixed(1);
        const lastX = coords[coords.length - 1][0].toFixed(1);
        area.setAttribute("d", `${lineD} L${lastX},206 L${firstX},206 Z`);
        area.setAttribute("fill", `url(#admin-area-${color})`);
        areasGroup.appendChild(area);
      }

      if (pointsGroup) {
        coords.forEach(([x, y]) => {
          const dot = document.createElementNS(svgNs, "circle");
          dot.setAttribute("cx", x.toFixed(1));
          dot.setAttribute("cy", y.toFixed(1));
          dot.setAttribute("r", "4");
          dot.setAttribute("class", `chart-point ${color}`);
          pointsGroup.appendChild(dot);
        });
      }
    });
    const firstVisibleIndex = 12 - count;
    const labels = chart.parentElement.querySelectorAll(".admin-chart-months [data-month-index]");
    labels.forEach((label) => { label.hidden = Number(label.dataset.monthIndex) < firstVisibleIndex; });
    const labelGrid = chart.parentElement.querySelector(".admin-chart-months");
    if (labelGrid) labelGrid.style.gridTemplateColumns = `repeat(${count}, minmax(0, 1fr))`;
  }

  function updateActivityRange(count) {
    const chart = document.querySelector(".admin-bar-chart");
    if (!chart) return;
    const bars = [...chart.querySelectorAll(".admin-bar-column[data-value]")];
    const visible = bars.slice(-count);
    const peak = Math.max(1, ...visible.map((bar) => Number(bar.dataset.value)));
    bars.forEach((bar) => {
      const show = visible.includes(bar);
      bar.hidden = !show;
      if (!show) return;
      const value = Number(bar.dataset.value);
      const fill = bar.querySelector(".admin-bar-track i");
      fill.style.height = `${value ? Math.max(5, Math.round(value * 100 / peak)) : 3}%`;
      fill.classList.toggle("active", Number(bar.dataset.monthIndex) === 11);
    });
    chart.style.gridTemplateColumns = `repeat(${visible.length}, minmax(0, 1fr))`;
    document.querySelectorAll("[data-admin-total]").forEach((total) => {
      const values = numberList(total.dataset.values).slice(-count);
      total.textContent = values.reduce((sum, value) => sum + value, 0).toLocaleString();
    });
  }

  document.querySelectorAll("[data-admin-range]").forEach((select) => {
    const update = () => {
      const count = Number(select.value) === 12 ? 12 : 6;
      if (select.dataset.adminRange === "line") updateLineRange(count);
      if (select.dataset.adminRange === "activity") updateActivityRange(count);
    };
    select.addEventListener("change", update);
    update();
  });

  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      search.focus();
    }
  });
})();
