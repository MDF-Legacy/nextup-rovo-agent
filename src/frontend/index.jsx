// "My Next Up" — shared UI Kit 2 frontend for the dashboard gadget and the
// full page. Shows a skeleton while loading, then 3–5 ranked cards.
import React, { useEffect, useState } from "react";
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  Stack,
  Text,
  useProductContext,
} from "@forge/react";
import { invoke } from "@forge/bridge";

const BORDER = { red: "#DE350B", amber: "#FF8B00", grey: "#97A0AF" };

const Card = ({ item }) => (
  <Box
    padding="space.200"
    backgroundColor="color.background.neutral.subtle"
  >
    <Inline space="space.200" alignBlock="center">
      <Text size="large">{item.rank}</Text>
      <Stack space="space.100">
        <Text>
          {item.key} — {item.title}
        </Text>
        <Text>{item.reasonLine}</Text>
        <Inline space="space.100">
          {item.chips.map((chip) => (
            <Text key={chip}>{chip}</Text>
          ))}
        </Inline>
      </Stack>
    </Inline>
  </Box>
);

const App = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const context = useProductContext();

  useEffect(() => {
    invoke("get-next-up", {})
      .then((res) => {
        if (res?.error) setError(res.error);
        else setData(res);
      })
      .catch((e) => setError(String(e?.message || e)));
  }, []);

  if (error) {
    return (
      <Stack space="space.200">
        <Heading size="medium">My Next Up</Heading>
        <Text>{error}</Text>
      </Stack>
    );
  }
  if (!data) {
    return (
      <Stack space="space.200">
        <Heading size="medium">My Next Up</Heading>
        <Text>Loading your ranked list…</Text>
      </Stack>
    );
  }
  if (data.ranked.length === 0) {
    return (
      <Stack space="space.200">
        <Heading size="medium">My Next Up</Heading>
        <Text>Nothing open is assigned to you. The right work, at the right moment.</Text>
      </Stack>
    );
  }
  return (
    <Stack space="space.200">
      <Heading size="medium">My Next Up</Heading>
      {data.ranked.map((item) => (
        <Card key={item.key} item={item} />
      ))}
      <Text>
        Ranked by a fixed formula: due date + who is blocked on you + priority.
        Ask the NextUp agent "Why #1?" for the score breakdown.
      </Text>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
