/**
 * Machine-readable error codes returned by the VS Code server.
 */
export enum ErrorCode {
  InvalidMessage = "INVALID_MESSAGE",
  Unauthorized = "UNAUTHORIZED",
  FileNotFound = "FILE_NOT_FOUND",
  OutsideRoot = "OUTSIDE_ROOT",
  AmbiguousRoot = "AMBIGUOUS_ROOT",
  InternalError = "INTERNAL_ERROR",
}
