"use client";

import type { SelectHTMLAttributes } from "react";

// A dropdown that applies the filter as soon as a choice is made. Without
// JavaScript it is an ordinary select and the Filter button still works.
export function AutoSubmitSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      onChange={(e) => {
        props.onChange?.(e);
        e.currentTarget.form?.requestSubmit();
      }}
    />
  );
}
