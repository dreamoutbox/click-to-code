import { createTheme } from "@mui/material/styles";

/**
 * Shared Material UI theme for the click-to-code example app.
 */
export const appTheme = createTheme({
  palette: {
    mode: "light",
    primary: {
      main: "#1976d2",
    },
    secondary: {
      main: "#9c27b0",
    },
  },
});
