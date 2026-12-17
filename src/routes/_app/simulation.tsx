import { createFileRoute } from "@tanstack/react-router";
import { SimulationPage } from "@/components/pages/SimulationPage";

export const Route = createFileRoute("/_app/simulation")({
  component: SimulationPage,
});
