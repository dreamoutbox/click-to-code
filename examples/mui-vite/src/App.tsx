import CodeIcon from "@mui/icons-material/Code";
import {
  Alert,
  AppBar,
  Box,
  Container,
  Stack,
  Toolbar,
  Typography,
} from "@mui/material";
import { CounterCard } from "./CounterCard";
import { ProfileForm } from "./ProfileForm";

/**
 * Root application layout for the Material UI + Vite click-to-code example.
 *
 * @example
 * <App />
 */
export function App() {
  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "grey.50" }}>
      <AppBar position="static">
        <Toolbar>
          <CodeIcon sx={{ mr: 1.5 }} />
          <Typography variant="h6" component="h1">
            Click to Code: Material UI + Vite Example
          </Typography>
        </Toolbar>
      </AppBar>
      <Container maxWidth="sm" sx={{ py: 4 }}>
        <Stack spacing={3}>
          <Alert severity="info">
            Press Alt+Shift+C and click any Material UI component to jump to its source in VS Code.
          </Alert>
          <CounterCard />
          <ProfileForm />
        </Stack>
      </Container>
    </Box>
  );
}
