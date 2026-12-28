// Each mounted list owns its page size. Do not persist it across navigation.
export const listPagination = {
  pageSizeOptions: [10, 20, 50, 100],
  showSizeChanger: true,
  showQuickJumper: true,
  responsive: true,
};

// For bounded child collections already in memory. Never pass server pages here.
export function localListPagination(onPage?: (page: number) => void) {
  let resized = false;
  return {
    ...listPagination,
    defaultPageSize: 20,
    onShowSizeChange: () => { resized = true; },
    onChange: (page: number) => {
      onPage?.(resized ? 1 : page);
      resized = false;
    },
  };
}
