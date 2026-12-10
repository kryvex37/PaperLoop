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

  function updateLineRange(count) {
    const chart = document.querySelector('[data-admin-chart="line"]');
    if (!chart) return;
    const allSeries = [...chart.querySelectorAll("path[data-chart-values]")].map((path) => ({
      path,
      values: numberList(path.dataset.chartValues).slice(-count),
    }));
    const peak = Math.max(1, ...allSeries.flatMap((series) => series.values));
    allSeries.forEach(({ path, values }) => {
      const points = values.map((value, index) => {
        const x = 18 + index * 684 / Math.max(1, values.length - 1);
        const y = 206 - value / peak * 174;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      });
      path.setAttribute("d", `M${points.join(" L")}`);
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
