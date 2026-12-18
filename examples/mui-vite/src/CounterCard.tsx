import AddIcon from "@mui/icons-material/Add";
import RemoveIcon from "@mui/icons-material/Remove";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import {
  Button,
  Card,
  CardActions,
  CardContent,
  Chip,
  Stack,
  Typography,
} from "@mui/material";
import { useState } from "react";

export interface CounterCardProps {
  /** Initial count displayed when the card mounts. */
  initialCount?: number;
}

/**
 * Interactive Material UI counter card for testing click-to-code element picking.
 *
 * @param props.initialCount Starting counter value (defaults to 0).
 * @example
 * <CounterCard initialCount={5} />
 */
export function CounterCard({ initialCount = 0 }: CounterCardProps) {
  const [count, setCount] = useState(initialCount);

  return (
    <Card variant="outlined">
      <CardContent>
        <Stack direction="row" alignItems="center" justifyContent="space-between" mb={1}>
          <Typography variant="h6" component="h2">
            Material UI Counter
          </Typography>
          <Chip
            label={count === 0 ? "Zero" : count > 0 ? "Positive" : "Negative"}
            color={count === 0 ? "default" : count > 0 ? "primary" : "warning"}
            size="small"
          />
        </Stack>
        <Typography variant="body2" color="text.secondary">
          Current value: <strong>{count}</strong>
        </Typography>
      </CardContent>
      <CardActions>
        <Button
          size="small"
          variant="contained"
          startIcon={<AddIcon />}
          onClick={() => setCount((prev) => prev + 1)}
        >
          Increment
        </Button>
        <Button
          size="small"
          variant="outlined"
          startIcon={<RemoveIcon />}
          onClick={() => setCount((prev) => prev - 1)}
        >
          Decrement
        </Button>
        <Button
          size="small"
          color="secondary"
          startIcon={<RestartAltIcon />}
          onClick={() => setCount(initialCount)}
        >
          Reset
        </Button>
      </CardActions>
    </Card>
  );
}
