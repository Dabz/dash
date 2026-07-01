import { useState, type ButtonHTMLAttributes, type MouseEvent } from "react";

type LoadingButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  loading?: boolean;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void | Promise<unknown>;
};

export function LoadingButton({ children, disabled, loading, onClick, ...props }: LoadingButtonProps) {
  const [internalLoading, setInternalLoading] = useState(false);
  const isLoading = loading ?? internalLoading;
  return (
    <button
      {...props}
      disabled={disabled || isLoading}
      onClick={(event) => {
        const result = onClick?.(event);
        if (result && typeof result === "object" && "then" in result) {
          setInternalLoading(true);
          Promise.resolve(result).finally(() => setInternalLoading(false));
        }
      }}
    >
      {isLoading ? <ButtonCog /> : children}
    </button>
  );
}

function ButtonCog() {
  return <span className="button-cog" aria-label="Loading" role="status" />;
}
