/* Globals provided by plain <script> tags in the dashboard shell (shared/templates/dashboard.twig). */

/** The part of Chart.js (vendor/chartjs/chart.umd.min.js) the overview chart uses. */
interface ChartInstance {
    destroy(): void;
}

interface Window {
    Chart?: new (canvas: HTMLCanvasElement, config: unknown) => ChartInstance;
}
