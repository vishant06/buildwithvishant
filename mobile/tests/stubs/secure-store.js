const mem = new Map();
export const getItemAsync = async (k) => mem.get(k) ?? null;
export const setItemAsync = async (k, v) => void mem.set(k, v);
export const deleteItemAsync = async (k) => void mem.delete(k);
