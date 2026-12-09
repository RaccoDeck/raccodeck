declare module '*.md?raw' {
  const content: string;
  export default content;
}

declare const __NSP_NETSUITE_BUILD_PROFILE__:
  | 'production'
  | 'internal-staging';
