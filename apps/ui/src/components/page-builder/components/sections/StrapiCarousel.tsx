import "server-only"

import { Container } from "@/components/elementary/Container"
import { StrapiBasicImage } from "@/components/page-builder/components/utilities/StrapiBasicImage"
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from "@/components/ui/carousel"
import type { PageBuilderComponentProps } from "@/types/general"
import type { Data } from "@/types/strapi-compat"

export function StrapiCarousel({
  component,
}: PageBuilderComponentProps & {
  component: Data.Component<"sections.carousel">
}) {
  return (
    <section>
      <Container className="flex justify-center px-16 py-8">
        <Carousel className="w-full">
          <CarouselContent className="-ml-1">
            {component.images?.map((item) => (
              <CarouselItem
                key={item.id}
                className="px-2 pl-1 md:basis-1/2 lg:basis-1/3"
              >
                <div className="relative h-96 w-full lg:w-80">
                  <StrapiBasicImage
                    component={item.image}
                    className="object-contain"
                    fill
                  />
                </div>
              </CarouselItem>
            ))}
          </CarouselContent>
          <CarouselPrevious />
          <CarouselNext />
        </Carousel>
      </Container>
    </section>
  )
}

StrapiCarousel.displayName = "StrapiCarousel"

export default StrapiCarousel
