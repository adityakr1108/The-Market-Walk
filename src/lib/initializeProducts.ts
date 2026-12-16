
import { productData } from './productData';
import type { database } from './database';

export const initializeProducts = (catalog: Pick<typeof database, 'getProducts' | 'createProduct'>) => {
  const existingProducts = catalog.getProducts();
  if (existingProducts.length >= 30) return;

  const existingNames = new Set(existingProducts.map(product => product.name));
  for (const product of productData) {
    if (!existingNames.has(product.name)) catalog.createProduct(product);
  }
};
