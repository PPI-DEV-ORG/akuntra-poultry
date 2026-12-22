import * as React from "react";
import { useLocalSearchParams } from "expo-router";
import { LendingDetailScreen } from "@/modules/lending/lending-detail-screen";

export default function LendingDetailRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <LendingDetailScreen id={Number(id || 0)} />;
}
