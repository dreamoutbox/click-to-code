import SaveIcon from "@mui/icons-material/Save";
import {
  Alert,
  Button,
  Card,
  CardContent,
  FormControlLabel,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import { useState, type FormEvent } from "react";

/**
 * Sample Material UI form demonstrating nested inputs and state feedback.
 *
 * @example
 * <ProfileForm />
 */
export function ProfileForm() {
  const [name, setName] = useState("Ada Lovelace");
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const status = notificationsEnabled ? "enabled" : "disabled";
    setSavedMessage(`Saved profile for ${name || "Anonymous"} (notifications ${status}).`);
  };

  return (
    <Card variant="outlined">
      <CardContent>
        <Typography variant="h6" component="h2" gutterBottom>
          Profile Settings
        </Typography>
        <Stack component="form" spacing={2} onSubmit={handleSubmit}>
          <TextField
            label="Display Name"
            size="small"
            value={name}
            onChange={(event) => setName(event.target.value)}
            fullWidth
          />
          <FormControlLabel
            control={
              <Switch
                checked={notificationsEnabled}
                onChange={(event) => setNotificationsEnabled(event.target.checked)}
              />
            }
            label="Enable notifications"
          />
          <Button type="submit" variant="contained" startIcon={<SaveIcon />}>
            Save Settings
          </Button>
          {savedMessage && <Alert severity="success">{savedMessage}</Alert>}
        </Stack>
      </CardContent>
    </Card>
  );
}
