const products = Object.freeze([
  Object.freeze({
    id: 'tradicional',
    name: 'Tradicional',
    description: 'Massa clássica com gotas de chocolate.',
    priceCents: 800,
    image: '/images/cookie_tradicional.png',
    imageAlt: 'Cookie tradicional artesanal com gotas de chocolate',
  }),
  Object.freeze({
    id: 'churros',
    name: 'Churros',
    description: 'Massa com toque de canela e recheio cremoso de doce de leite.',
    priceCents: 900,
    image: '/images/cookie_churros.png',
    imageAlt: 'Cookie sabor churros artesanal',
  }),
  Object.freeze({
    id: 'nutella',
    name: 'Nutella',
    description: 'Massa tradicional com recheio de Nutella.',
    priceCents: 1000,
    image: '/images/cookie_nutella.png',
    imageAlt: 'Cookie artesanal recheado de creme de avelã',
  }),
  Object.freeze({
    id: 'red-velvet',
    name: 'Red Velvet com Cream Cheese',
    description: 'Massa red velvet e recheio cremoso de cream cheese.',
    priceCents: 1000,
    image: '/images/cookie_red_velvet.png',
    imageAlt: 'Cookie red velvet com recheio de cream cheese',
  }),
]);

const productsById = new Map(products.map((product) => [product.id, product]));

function publicCatalog() {
  return products.map(({ id, name, description, priceCents, image, imageAlt }) => ({
    id,
    name,
    description,
    priceCents,
    image,
    imageAlt,
  }));
}

module.exports = { products, productsById, publicCatalog };
